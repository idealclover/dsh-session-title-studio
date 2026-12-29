import test from 'node:test'
import assert from 'node:assert/strict'
let runtime
try {
  const [sessions, { createUserMessage }, { createHistoryAdapter }] = await Promise.all([
    import('./host-session.js'), import('@deepseek-ai/dsh-llm'), import('../lib/history.js'),
  ])
  runtime = { ...sessions, createUserMessage, createHistoryAdapter }
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
}
const skip = !runtime && 'Host dependencies unavailable'

function fixture(options = {}) {
  const { createSession, createUserMessage, createHistoryAdapter } = runtime
  const sessions = new Map()
  const db = new Map()
  const writes = []
  const closes = []
  const notifications = []
  const checkpoints = []
  const eventsOf = (id, pinned = false) => {
    const s = createSession(id)
    const events = [s.append('user/message', createUserMessage({
      content: [{ type: 'text', text: '历史会话标题生成测试' }], source: { kind: 'user' },
    }), { surfaceOp: 'append' })]
    if (pinned) events.push(s.append('session/title', {
      title: '手动标题', messageSeqs: [], source: { kind: 'user' },
    }))
    return { header: s.header, events, locked: false }
  }
  db.set('cold', eventsOf('cold', options.pinned))
  const store = {
    list: async () => [...db.values()].map((entry) => ({ header: entry.header })),
    async open(id, access) {
      const row = db.get(id)
      if (access === 'write' && row.locked) {
        throw Object.assign(new Error('writer held'), { name: 'SessionAlreadyOwnedError', sessionId: id })
      }
      if (access === 'write') row.locked = true
      return {
        id, header: row.header, inheritedEventCount: 0,
        read: async () => ({ events: row.events, eventState: 'shared-frozen' }),
        append: async (events) => {
          assert.equal(events[0].seq, row.events.length)
          writes.push(...events)
          row.events = [...row.events, ...events]
        },
        flush: async () => { if (options.flushFails) throw new Error('flush failed') },
        close: async () => { if (access === 'write') row.locked = false; closes.push(access) },
      }
    },
  }
  let modelCalls = 0
  let liveCalls = 0
  const ctx = {
    get: (name) => name === 'sessionData' ? { getState: () => undefined }
      : name === 'sessionPersistence' ? store : name === 'sessionProjectionCache' && options.publication ? {
      write: async (session) => {
        assert.equal(db.get(session.id).locked, true, 'cache repair must finish while writer ownership is held')
        assert.equal(db.get(session.id).events.at(-1).type, 'session/title')
        checkpoints.push(session.id)
      },
    } : undefined,
    sessions: { list: () => [...sessions.values()], get: (id) => sessions.get(id), messageProjections: [] },
    sessionTitle: { get: () => undefined },
    ...(options.publication ? {
      sessionProjections: { snapshot: (session) => ({ asOfSeq: session.seq - 1, values: {
        title: db.get(session.id).events.at(-1).data.title,
        sessionListMetadata: { blank: false, lastPromptAt: 100 },
      } }) },
      emit: (name, summary) => {
        assert.equal(db.get(summary.sessionId).locked, false, 'push occurs after ownership closes')
        notifications.push({ name, summary })
      },
    } : {}),
  }
  const adapter = createHistoryAdapter(ctx, {
    generate: async (request) => {
      modelCalls += 1
      assert.equal(ctx.sessions.list().length, 0, 'cold generator must not publish a session')
      assert.equal(db.get('cold').locked, true, 'writer lock spans generation')
      request.session.append('session/title-llm-request', {
        titleProvider: 'session-title-studio', messageSeqs: [0],
        route: { provider: 'test', model: 'cheap' }, system: 'Title this', messages: [], maxTokens: 64,
      })
      if (options.generateFails) throw new Error('model failed')
      if (options.abort) options.abort.abort(new Error('cancelled'))
      return { title: '重建的历史标题', messageSeqs: [0], model: { provider: 'test', model: 'cheap' } }
    },
    refreshLive: async () => { liveCalls += 1; return { ok: true, snapshot: { title: 'live' } } },
    inputCountOf: () => 1,
    policy: () => ({ includeSubagents: false }),
  })
  return { adapter, db, writes, closes, sessions, notifications, checkpoints,
    calls: () => ({ modelCalls, liveCalls }) }
}

test('cold preview reads only; cold generation appends valid contiguous events and releases lock', { skip }, async () => {
  const h = fixture()
  const preview = await h.adapter.enumerate()
  assert.equal(preview.entries[0].live, false)
  assert.equal(h.calls().modelCalls, 0)
  assert.equal(h.writes.length, 0)
  const result = await h.adapter.refresh(preview.entries[0], { force: false, signal: new AbortController().signal })
  assert.equal(result.ok, true)
  assert.deepEqual(h.writes.map((event) => event.type), ['session/end-seed', 'session/title-llm-request', 'session/title'])
  assert.deepEqual(h.writes.map((event) => event.seq), [1, 2, 3])
  assert.equal(h.db.get('cold').locked, false)
  assert.equal(h.sessions.size, 0)
  const restored = runtime.restoreSession(h.db.get('cold').header, h.db.get('cold').events)
  assert.equal(restored.seq, 5) // a fresh detached restore adds its own end-seed boundary
})

test('an existing restore boundary is never appended twice', { skip }, async () => {
  const h = fixture()
  const row = h.db.get('cold')
  row.events.push(Object.freeze({ type: 'session/end-seed', data: Object.freeze({}), seq: 1, time: Date.now() }))
  const result = await h.adapter.refresh({ id: 'cold' }, { force: false })
  assert.equal(result.ok, true, result.error?.stack)
  assert.deepEqual(h.writes.map(e => e.type), ['session/title-llm-request', 'session/title'])
  assert.deepEqual(h.writes.map(e => e.seq), [2, 3])
})

test('single-target inspection is read-only and never scans the whole corpus', { skip }, async () => {
  const h = fixture({ pinned: true })
  const inspected = await h.adapter.inspectTarget('cold', new AbortController().signal)
  assert.equal(inspected.id, 'cold')
  assert.equal(inspected.pinned, true)
  assert.equal(inspected.hasInput, true)
  assert.equal(inspected.live, false)
  assert.deepEqual(h.calls(), { modelCalls: 0, liveCalls: 0 })
  assert.equal(h.writes.length, 0)
  assert.deepEqual(h.closes, ['read'])
  assert.equal(h.db.get('cold').locked, false)
})

test('pins are rechecked under lock and protected unless forced', { skip }, async () => {
  const h = fixture({ pinned: true })
  const result = await h.adapter.refresh({ id: 'cold' }, { force: false, signal: new AbortController().signal })
  assert.equal(result.skip, 'pinned')
  assert.equal(h.calls().modelCalls, 0)
  assert.equal(h.db.get('cold').locked, false)
  assert.equal((await h.adapter.refresh({ id: 'cold' }, {
    force: true, signal: new AbortController().signal,
  })).ok, true)
})

test('writer held by another process is skipped without forced unlock', { skip }, async () => {
  const h = fixture()
  h.db.get('cold').locked = true
  const result = await h.adapter.refresh({ id: 'cold' }, { force: true, signal: new AbortController().signal })
  assert.equal(result.skip, 'owned-elsewhere')
  assert.equal(h.calls().modelCalls, 0)
  assert.equal(h.db.get('cold').locked, true)
})

test('a historical target opened in the meantime uses the live path', { skip }, async () => {
  const h = fixture()
  h.sessions.set('cold', { id: 'cold' })
  const result = await h.adapter.refresh({ id: 'cold' }, { force: false, signal: new AbortController().signal })
  assert.equal(result.ok, true)
  assert.deepEqual(h.calls(), { modelCalls: 0, liveCalls: 1 })
  assert.equal(h.closes.length, 0)
})

test('failed or cancelled models preserve audit but do not write a new title', { skip }, async () => {
  for (const options of [{ generateFails: true }, { abort: new AbortController() }]) {
    const h = fixture(options)
    const result = await h.adapter.refresh({ id: 'cold' }, {
      force: false, signal: options.abort?.signal ?? new AbortController().signal,
    })
    assert.equal(result.ok, false)
    assert.deepEqual(h.writes.map((event) => event.type), ['session/end-seed', 'session/title-llm-request'])
    assert.equal(h.db.get('cold').locked, false)
  }
})

test('invalid restored history is not modified, even by a boundary event', { skip }, async () => {
  const h = fixture()
  const row = h.db.get('cold')
  row.events = [{ ...row.events[0], seq: 42 }]
  const result = await h.adapter.refresh({ id: 'cold' }, { force: false, signal: new AbortController().signal })
  assert.equal(result.ok, false)
  assert.equal(h.writes.length, 0)
  assert.equal(h.calls().modelCalls, 0)
  assert.equal(row.locked, false)
})

test('durability failure is not reported as success and still closes ownership', { skip }, async () => {
  const h = fixture({ flushFails: true })
  const result = await h.adapter.refresh({ id: 'cold' }, { force: false, signal: new AbortController().signal })
  assert.equal(result.ok, false)
  assert.match(result.error.message, /flush failed/)
  assert.equal(h.db.get('cold').locked, false)
})

test('durable cold title repairs list cache and pushes an exact targeted upsert', { skip }, async () => {
  const h = fixture({ publication: true })
  const result = await h.adapter.refresh({ id: 'cold' }, { force: false, signal: new AbortController().signal })
  assert.equal(result.ok, true)
  assert.deepEqual(h.checkpoints, ['cold'])
  assert.equal(h.notifications.length, 1)
  assert.equal(h.notifications[0].name, 'api-session/added')
  assert.equal(h.notifications[0].summary.projections.kind, 'sequenced')
  assert.equal(h.notifications[0].summary.projections.values.title, result.snapshot.title)
  assert.equal(h.notifications[0].summary.projections.asOfSeq, result.snapshot.eventSeq)
})

test('failed durable append/flush never publishes a title as refreshed', { skip }, async () => {
  const h = fixture({ publication: true, flushFails: true })
  const result = await h.adapter.refresh({ id: 'cold' }, { force: false, signal: new AbortController().signal })
  assert.equal(result.ok, false)
  assert.equal(h.notifications.length, 0)
  assert.equal(h.checkpoints.length, 0)
})

test('a repeated cold preview reuses summaries until the stored revision moves', { skip }, async () => {
  const { createSession, createUserMessage, createHistoryAdapter } = runtime
  let revision = 'rev-1'
  let opens = 0
  const rows = new Map()
  for (const id of ['cached-a', 'cached-b']) {
    const session = createSession(id)
    rows.set(id, {
      header: session.header,
      events: [session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: '缓存复用的历史会话消息' }], source: { kind: 'user' },
      }), { surfaceOp: 'append' })],
    })
  }
  const store = {
    list: async () => [...rows.values()].map((row) => ({ header: row.header, revision })),
    open: async (id) => {
      opens += 1
      const row = rows.get(id)
      return { header: row.header, read: async () => ({ events: row.events }), close: async () => {} }
    },
  }
  const ctx = {
    get: (name) => name === 'sessionData' ? { getState: () => undefined }
      : name === 'sessionPersistence' ? store : undefined,
    sessions: { list: () => [], get: () => undefined, messageProjections: [] },
    sessionTitle: { get: () => undefined },
    logger: { warn() {} },
  }
  const adapter = createHistoryAdapter(ctx, {
    generate: async () => ({}),
    refreshLive: async () => ({}),
    policy: () => ({ includeSubagents: false }),
    inputCountOf: () => 1,
  })
  const first = await adapter.enumerate()
  assert.deepEqual(first.entries.map((entry) => entry.id), ['cached-a', 'cached-b'])
  assert.equal(opens, 2, 'the first preview opens every cold session')
  const second = await adapter.enumerate()
  assert.equal(opens, 2, 'an unchanged stored revision must not reopen anything')
  assert.deepEqual(second.entries.map((entry) => entry.id), first.entries.map((entry) => entry.id))
  assert.deepEqual(second.entries.map((entry) => entry.title), first.entries.map((entry) => entry.title))
  revision = 'rev-2'
  const third = await adapter.enumerate()
  assert.equal(opens, 4, 'a changed stored revision must re-read every session')
  assert.deepEqual(third.entries.map((entry) => entry.id), first.entries.map((entry) => entry.id))
})
