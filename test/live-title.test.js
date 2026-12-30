import test from 'node:test'
import assert from 'node:assert/strict'

let host
try {
  const { Context } = await import('@deepseek-ai/cordis')
  host = { Context }
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
}

const options = {
  skip: !host && 'Host dependencies unavailable', timeout: 10000,
}

async function setup(t, recipe = { provider: 'test', model: 'fixture' }, waitForTitle) {
  const [studio, sessions, projections, titles, llm, timer] = await Promise.all([
    import('../index.js'), import('./host-session.js'), import('@deepseek-ai/dsh-session-projection'),
    import('@deepseek-ai/dsh-session-title'), import('@deepseek-ai/dsh-llm'),
    import('@deepseek-ai/cordis-plugin-timer'),
  ])
  const ctx = new host.Context()
  t.after(() => ctx.fiber.dispose())
  await sessions.mountSessionData(ctx)
  await ctx.plugin(sessions.SessionStore)
  await ctx.plugin(projections.SessionProjectionRegistry)
  ctx.provide('agents', { get: () => undefined })
  await ctx.plugin(titles.SessionTitleService, { fallbackMaxWords: 6, fallbackMaxBytes: 60, maxTitleBytes: 80 })
  const session = sessions.createLiveSession(ctx, 'studio-live-test')
  const send = () => session.append('user/message', llm.createUserMessage({
    source: { kind: 'user' }, content: [{ type: 'text', text: '请检查新旧版本兼容性' }],
  }), { surfaceOp: 'append' })
  const requests = []
  ctx.provide('llm', { async prepareCall(config) {
    return { config, async *stream(options) {
      requests.push(config)
      assert.equal(options.purpose, 'session-title')
      assert.equal(options.sessionId, session.id)
      assert.match(options.messages[0].content[0].text, /新旧版本兼容性/)
      if (waitForTitle) await waitForTitle
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: '版本兼容性验证' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: '版本兼容性验证' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } }
  } })
  let command
  ctx.provide('commands', { register(value) { command = value; return () => {} } })
  await ctx.plugin(timer.default)
  const mount = () => ctx.plugin(studio, { recipe, policy: {} })
  return { ctx, session, send, requests, mount, llm, get command() { return command } }
}

test('the Studio entry loads and the Host saves a provider title on a live session', options, async (t) => {
  const app = await setup(t)
  app.send()
  await app.mount()
  const { ctx, session, command, requests } = app
  assert.equal(command?.name, 'title')
  const result = await command.handler({ agent: { session }, rawInput: 'refresh', signal: new AbortController().signal })
  assert.equal(result.kind, 'success', result.text)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].provider, 'test')
  assert.equal(requests[0].model, 'fixture')
  const saved = ctx.sessionTitle.get(session)
  assert.equal(saved.title, '版本兼容性验证')
  assert.equal(saved.source.provider, 'session-title-studio')
  assert.deepEqual(saved.messageSeqs, [0])
  const status = await command.handler({ agent: { session }, rawInput: 'status', signal: new AbortController().signal })
  assert.match(status.text, /Messages covered: 1 \/ 1/)
})

const settle = () => new Promise(resolve => setImmediate(resolve))

function openTurn(app, turn = 1) {
  app.session.append('turn/start', { turn })
  app.session.append('step/start', { turn, step: 1 })
  return app.send().seq
}

function closeTurn({ session, llm }, { turn = 1, native = false } = {}) {
  const source = native
    ? { provider: 'local', model: 'native' }
    : {
        provider: 'federated/codex', model: 'external',
        replayState: { schema: 'dsh.federated.replay.v1', harness: 'codex' },
      }
  session.append('assistant/message', {
    turn, step: 1, stream: [],
    message: llm.createAssistantMessage({ source, content: [{ type: 'text', text: '已检查' }] }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn, step: 1 })
  session.append('turn/end', { turn, reason: { kind: native ? 'completed' : 'blocked' } })
}

function provideTogether({ ctx, session }) {
  let hook
  ctx.provide('togetherHost', {
    registerTurnHook(value) {
      assert.equal(hook, undefined)
      hook = value
      return () => { hook = undefined }
    },
  })
  return {
    get registered() { return !!hook },
    send(harness, turn = 1, signal = new AbortController().signal) {
      // Together awaits this callback and appends any string it returns.
      assert.ok(hook, 'Together hook is registered')
      assert.equal(hook.appendUserSuffix({ session, harness, turn, signal }), undefined)
    },
  }
}

for (const delayed of [false, true]) {
  test(`Together sends the first title request before any reply (${delayed ? 'late' : 'early'} fallback)`, options, async t => {
    const app = await setup(t)
    const together = provideTogether(app)
    const owner = await app.mount()
    const seq = openTurn(app)
    if (!delayed) await settle()
    assert.equal(app.requests.length, 0)
    const harness = delayed ? 'antigravity' : 'codex'
    together.send(harness)
    together.send(harness)
    await settle()
    assert.equal(app.requests.length, 1)
    assert.equal(app.requests[0].model, 'fixture')
    const title = app.ctx.sessionTitle.get(app.session)
    assert.equal(title.source.provider, 'session-title-studio')
    assert.deepEqual(title.messageSeqs, [seq])
    assert.equal(app.session.requestHeader(), undefined)
    closeTurn(app)
    openTurn(app, 2)
    together.send(harness, 2)
    closeTurn(app, { turn: 2 })
    await settle()
    assert.equal(app.requests.length, 1)
    await owner.dispose()
    assert.equal(together.registered, false)
  })
}

test('a late Together service ignores native, cancelled and unrelated sends', options, async t => {
  const app = await setup(t)
  await app.mount()
  const together = provideTogether(app)
  openTurn(app)
  await settle()
  together.send('dsh')
  together.send('codex', 2)
  together.send('codex', 1, AbortSignal.abort())
  await settle()
  assert.equal(app.requests.length, 0)
  app.ctx.sessionTitle.rename(app.session, '我的标题')
  together.send('codex')
  closeTurn(app)
  await settle()
  assert.equal(app.requests.length, 0)
  assert.equal(app.ctx.sessionTitle.get(app.session).title, '我的标题')
})

test('a manual rename wins while the external reply and the title are both pending', options, async t => {
  const title = Promise.withResolvers()
  const app = await setup(t, undefined, title.promise)
  const together = provideTogether(app)
  await app.mount()
  openTurn(app)
  together.send('claude')
  try {
    await settle()
    assert.equal(app.requests.length, 1)
    assert.equal(app.ctx.sessionTitle.get(app.session).source.kind, 'fallback')
    app.ctx.sessionTitle.rename(app.session, '我的标题')
  } finally {
    title.resolve()
  }
  closeTurn(app)
  await settle()
  assert.equal(app.requests.length, 1)
  assert.equal(app.ctx.sessionTitle.get(app.session).title, '我的标题')
})

for (const delayed of [false, true]) {
  test(`Together first turn generates one title with ${delayed ? 'late' : 'early'} fallback`, options, async t => {
    const app = await setup(t)
    await app.mount()
    const { ctx, session, requests } = app
    const seq = openTurn(app)
    if (!delayed) {
      await settle()
      assert.equal(ctx.sessionTitle.get(session).source.kind, 'fallback')
      session.append('request/context', { provider: 'federated/codex', model: 'external', contextWindow: 16000 })
    }
    assert.equal(requests.length, 0)
    closeTurn(app)
    await settle()
    assert.equal(requests.length, 1)
    assert.equal(requests[0].provider, 'test')
    assert.equal(requests[0].model, 'fixture')
    const title = ctx.sessionTitle.get(session)
    assert.equal(title.source.provider, 'session-title-studio')
    assert.deepEqual(title.messageSeqs, [seq])
    assert.equal(session.requestHeader(), undefined)
    openTurn(app, 2)
    closeTurn(app, { turn: 2 })
    await settle()
    assert.equal(requests.length, 1)
  })
}

test('native requests still start exactly once on their own header before turn end', options, async t => {
  const app = await setup(t, {})
  await app.mount()
  const { ctx, session, requests } = app
  openTurn(app)
  session.append('request/header', {
    header: { config: { provider: 'local', model: 'native' } },
    reason: 'initial',
  })
  await settle()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].provider, 'local')
  assert.equal(ctx.sessionTitle.get(session).source.provider, 'session-title-studio')
  closeTurn(app, { native: true })
  await settle()
  assert.equal(requests.length, 1)
})

test('Together leaves the fallback in place without a separate title model', options, async t => {
  const app = await setup(t, {})
  const together = provideTogether(app)
  await app.mount()
  openTurn(app)
  together.send('claude')
  await settle()
  closeTurn(app)
  await settle()
  assert.equal(app.requests.length, 0)
  assert.equal(app.ctx.sessionTitle.get(app.session).source.kind, 'fallback')
  const status = await app.command.handler({ agent: { session: app.session }, rawInput: 'status' })
  assert.match(status.text, /title-model-required/)
})

test('a manual rename during the first Together turn stays pinned', options, async t => {
  const app = await setup(t)
  await app.mount()
  openTurn(app)
  await settle()
  app.ctx.sessionTitle.rename(app.session, '我的标题')
  closeTurn(app)
  await settle()
  assert.equal(app.requests.length, 0)
  assert.equal(app.ctx.sessionTitle.get(app.session).title, '我的标题')
})

test('Together does not supersede a concurrent manual title request', options, async t => {
  const app = await setup(t)
  await app.mount()
  openTurn(app)
  await settle()
  const result = app.command.handler({ agent: { session: app.session }, rawInput: 'refresh' })
  closeTurn(app)
  assert.equal((await result).kind, 'success')
  await settle()
  assert.equal(app.requests.length, 1)
  assert.equal(app.ctx.sessionTitle.get(app.session).source.provider, 'session-title-studio')
})

test('0.4 title requests use the host auxiliary route unless Studio has its own route', options, async t => {
  const api = await import('@deepseek-ai/dsh-session-title-llm')
  if (!api.bindSessionTitleModel) return // The earlier host has only the primary route.
  const { AuxiliaryModel } = await import('@deepseek-ai/dsh-auxiliary-model')
  for (const explicit of [false, true]) {
    const app = await setup(t, explicit ? { provider: 'test', model: 'fixture' } : {})
    await app.ctx.plugin(AuxiliaryModel, { model: { provider: 'local', model: 'auxiliary' } })
    await app.mount()
    openTurn(app)
    app.session.append('request/header', { header: { config: { provider: 'local', model: 'primary' } }, reason: 'initial' })
    await settle()
    assert.deepEqual(app.requests.map(request => request.model), [explicit ? 'fixture' : 'auxiliary'])
    assert.equal(app.session.requestHeader().config.model, 'primary')
    closeTurn(app, { native: true })
  }
})
