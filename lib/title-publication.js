const listKeys = ['title', 'sessionListMetadata']

function readList(ctx, subject) {
  const projections = ctx.sessionProjections
  const snapshot = projections.getProjections
    ? projections.getProjections(subject, listKeys)
    : projections.snapshot(subject, listKeys)
  // A stopped unit can still return a stale value under a newer log watermark.
  if (snapshot.error || listKeys.some(key => snapshot.meta?.[key]?.error)) {
    throw snapshot.error ?? new Error('会话标题或列表状态读取失败。')
  }
  return snapshot
}

/** Build a targeted session-list upsert from an exact (never cached-hint) cut. */
export function titleListSummary(ctx, session, snapshot) {
  const header = session.header
  const metadata = snapshot.values.sessionListMetadata
  const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
  const agent = agents?.get(session.id)
  const attached = ctx.sessions.get(session.id) === session
  return {
    sessionId: session.id,
    updatedAt: Math.max(header.createdAt, metadata?.lastPromptAt ?? 0),
    agentAvailable: attached && agent?.session === session,
    running: attached && agent?.session === session && agent.status === 'running',
    blank: metadata?.blank ?? false,
    formatStatus: 'current',
    ...(header.cwd === undefined ? {} : { cwd: header.cwd }),
    ...(header.parentSession === undefined ? {} : { parentSessionId: header.parentSession }),
    ...(header.origin === undefined ? {} : { origin: header.origin }),
    projections: {
      kind: 'sequenced', asOfSeq: snapshot.asOfSeq,
      values: { title: snapshot.values.title },
    },
  }
}

/** Recheck live state synchronously so a just-resumed session is not downgraded. */
export function publishTitleList(ctx, session, exact) {
  if (typeof ctx.emit !== 'function' || !Object.hasOwn(exact.values, 'title')) return
  const live = ctx.sessions.get(session.id)
  const current = live ?? session
  const cut = live ? readList(ctx, live) : exact
  if (typeof cut.values.title !== 'string') return
  ctx.emit('api-session/added', titleListSummary(ctx, current, cut))
}

/** Called while cold write ownership is still held, after the log is durable.
 * A failed derived-cache write never rolls back or misreports a saved title.
 */
export async function prepareTitlePublication(ctx, session) {
  const warnings = []
  const cache = typeof ctx.get === 'function' ? ctx.get('sessionProjectionCache') : undefined
  if (cache?.write) {
    try { await cache.write(session) }
    catch (error) { warnings.push(`标题已保存，但列表缓存同步失败：${error.message ?? String(error)}`) }
  }
  if (!ctx.sessionProjections?.getProjections && !ctx.sessionProjections?.snapshot) return { warnings }
  try {
    const exact = readList(ctx, session)
    return { warnings, publish: () => publishTitleList(ctx, session, exact) }
  } catch (error) {
    warnings.push(`标题已保存，但列表通知准备失败：${error.message ?? String(error)}`)
    return { warnings }
  }
}

/** Read-only repair. Never open a writer or resume an Agent for a notification. */
export async function synchronizeStoredTitles(ctx, signal) {
  const store = ctx.get('sessionPersistence')
  const cache = ctx.get('sessionProjectionCache')
  const data = ctx.get('sessionData')
  const modern = data?.open && ctx.sessionProjections?.getProjections
  if (!store?.list || (!modern && (!store?.open || !cache?.coldSnapshot))) {
    throw new Error('当前部署不支持历史标题列表同步。')
  }
  const records = await store.list({ signal })
  let synchronized = 0
  let skipped = 0
  const failures = []
  for (const record of records) {
    signal?.throwIfAborted()
    const id = record.header.id
    const live = ctx.sessions.get(id)
    try {
      let exact
      let header = record.header
      if (live) {
        exact = readList(ctx, live)
      } else if (modern) {
        const view = await data.open(id, { mode: 'read', signal })
        try {
          header = view.header
          exact = readList(ctx, view)
          // Interrupted-turn closers can exist only in this read-only view.
          if (Number.isSafeInteger(view.persistedEventCount)) {
            exact = { ...exact, asOfSeq: Math.min(exact.asOfSeq, view.persistedEventCount - 1) }
          }
        } finally { await view.close() }
      } else {
        const handle = await store.open(id, 'read', { signal })
        try {
          header = handle.header
          const { events } = await handle.read(0, Number.MAX_SAFE_INTEGER, { signal })
          exact = cache.coldSnapshot(header, handle.inheritedEventCount, events)
        } finally { await handle.close() }
      }
      signal?.throwIfAborted()
      if (typeof exact.values.title !== 'string') { skipped += 1; continue }
      publishTitleList(ctx, live ?? { id, header }, exact)
      synchronized += 1
    } catch (error) {
      if (signal?.aborted) throw error
      failures.push({ id, message: error.message ?? String(error) })
    }
  }
  return { synchronized, skipped, failures, modelRequests: 0 }
}
