import test from 'node:test'
import assert from 'node:assert/strict'

let host
try {
  const { Context } = await import('@deepseek-ai/cordis')
  host = { Context }
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
}

test('the Studio entry loads and the Host saves a provider title on a live session', {
  skip: !host && 'Host dependencies unavailable', timeout: 10000,
}, async (t) => {
  const [studio, sessions, projections, titles, llm] = await Promise.all([
    import('../index.js'), import('./host-session.js'), import('@deepseek-ai/dsh-session-projection'),
    import('@deepseek-ai/dsh-session-title'), import('@deepseek-ai/dsh-llm'),
  ])
  const ctx = new host.Context()
  t.after(() => ctx.fiber.dispose())
  await sessions.mountSessionData(ctx)
  await ctx.plugin(sessions.SessionStore)
  await ctx.plugin(projections.SessionProjectionRegistry)
  ctx.provide('agents', { get: () => undefined })
  await ctx.plugin(titles.SessionTitleService, { fallbackMaxWords: 6, fallbackMaxBytes: 60, maxTitleBytes: 80 })
  const session = sessions.createLiveSession(ctx, 'studio-live-test')
  session.append('user/message', llm.createUserMessage({
    source: { kind: 'user' }, content: [{ type: 'text', text: '请检查新旧版本兼容性' }],
  }), { surfaceOp: 'append' })
  let requests = 0
  ctx.provide('llm', { async prepareCall(config) {
    return { config, async *stream(options) {
      requests++
      assert.equal(options.purpose, 'session-title')
      assert.equal(options.sessionId, session.id)
      assert.match(options.messages[0].content[0].text, /新旧版本兼容性/)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: '版本兼容性验证' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: '版本兼容性验证' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } }
  } })
  let command
  ctx.provide('commands', { register(value) { command = value; return () => {} } })
  ctx.provide('timer', {})
  await ctx.plugin(studio, { recipe: { provider: 'test', model: 'fixture' }, policy: {} })
  assert.equal(command?.name, 'title')
  const result = await command.handler({ agent: { session }, rawInput: 'refresh', signal: new AbortController().signal })
  assert.equal(result.kind, 'success', result.text)
  assert.equal(requests, 1)
  const saved = ctx.sessionTitle.get(session)
  assert.equal(saved.title, '版本兼容性验证')
  assert.equal(saved.source.provider, 'session-title-studio')
  assert.deepEqual(saved.messageSeqs, [0])
  const status = await command.handler({ agent: { session }, rawInput: 'status', signal: new AbortController().signal })
  assert.match(status.text, /Messages covered: 1 \/ 1/)
})
