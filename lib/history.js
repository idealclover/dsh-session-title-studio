import { foldSessionTitle, normalizeSessionTitle, SessionTitleProviderId } from '@deepseek-ai/dsh-session-title'
import { prepareTitlePublication, synchronizeStoredTitles } from './title-publication.js'

export const isSubagentHeader = (header) =>
  header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0

/** Match the official title provider's human-text eligibility. */
export function titleMessages(events) {
  return events.flatMap((event) => {
    if (event.type !== 'user/message' || event.data?.source?.kind !== 'user') return []
    const text = (event.data.content ?? []).filter((block) => block.type === 'text')
      .map((block) => block.text).join('\n')
    return normalizeSessionTitle(text, Number.MAX_SAFE_INTEGER).length
      ? [{ seq: event.seq, text }] : []
  })
}

/** Emptiness probe: stop at the first eligible human message instead of collecting every text. */
export function hasTitleInput(events) {
  for (const event of events) {
    if (event.type !== 'user/message' || event.data?.source?.kind !== 'user') continue
    const text = (event.data.content ?? []).filter((block) => block.type === 'text')
      .map((block) => block.text).join('\n')
    if (normalizeSessionTitle(text, Number.MAX_SAFE_INTEGER).length) return true
  }
  return false
}

const errorText = (error) => error instanceof Error ? error.message : String(error)

// Every "all conversations" preview used to open, fully read and fold each cold session
// again, re-reading the whole stored corpus on each run. Cache one summary per session,
// keyed by the Host's stored revision (derived from file size/mtime/inode, so any content
// change invalidates it): a hit skips open and read entirely and never retains an event
// body. Bounded to 2000 entries, evicted in insertion order.
const coldSummaryCache = new Map()
const COLD_SUMMARY_CACHE_MAX = 2000
const COLD_READ_CONCURRENCY = 8

function rememberColdSummary(id, revision, summary) {
  if (typeof revision !== 'string' || revision.length === 0) return
  coldSummaryCache.delete(id)
  coldSummaryCache.set(id, { revision, summary })
  for (const oldest of coldSummaryCache.keys()) {
    if (coldSummaryCache.size <= COLD_SUMMARY_CACHE_MAX) break
    coldSummaryCache.delete(oldest)
  }
}

// Use a validated in-memory copy under our existing writer lock. Opening
// sessionData in write mode would acquire a second writer and could persist
// interrupted-turn closers even for a protected/skipped title.
async function restoreDetached(ctx, id, seed, handle, captured) {
  const core = await import('@deepseek-ai/dsh-session')
  const projections = ctx.sessions.messageProjections
  const { header, inheritedEventCount } = handle
  if (typeof core.Session?.fromRestore === 'function') {
    // Older Hosts append an implicit boundary but expose no SessionData
    // suffix. Supply the same boundary so it can be persisted without gaps.
    const events = [...seed.events]
    const boundary = events.at(-1)?.type !== 'session/end-seed'
      ? Object.freeze({ type: 'session/end-seed', seq: events.length,
        time: Date.now(), data: Object.freeze({}) }) : undefined
    if (boundary) events.push(boundary)
    const detached = core.Session.fromRestore(id, events, header,
      inheritedEventCount, seed.eventState, projections)
    if (boundary) captured.push(boundary)
    return detached
  }
  const [{ Session }, { ArraySessionData }] = await Promise.all([
    import('@deepseek-ai/dsh-session-store'), import('@deepseek-ai/dsh-session-data'),
  ])
  const log = core.checkSessionLog(id, structuredClone(header), seed.events,
    inheritedEventCount, seed.eventState)
  // 0.3 binds each log to the service that owns the registered state map.
  // 0.2.3 has the single-argument constructor and no getState method.
  const service = ctx.get('sessionData')
  if (typeof ArraySessionData.prototype.getState === 'function' && !service?.getState) {
    throw new Error('历史会话重建需要 DSH 的 sessionData 服务。')
  }
  const data = new ArraySessionData(log, service)
  const offset = data.seq
  const detached = Session.fromData(data, { mode: 'restore', projections })
  // Persist only the boundary produced by a successful restore, once.
  captured.push(...await data.readEvents(offset))
  return detached
}

/** Detached read/write adapter for DSH 0.2 and 0.3. */
export function createHistoryAdapter(ctx, { generate, refreshLive, policy, inputCountOf }) {
  const persistence = () => {
    const store = ctx.get('sessionPersistence')
    if (!store?.list || !store?.open) throw new Error('当前部署没有可用的会话持久化服务。')
    return store
  }

  const liveEntry = (session) => ({
    id: session.id, title: ctx.sessionTitle.get(session)?.title ?? session.id,
    pinned: ctx.sessionTitle.get(session)?.source?.kind === 'user',
    live: true, header: session.header, session,
  })

  return {
    async enumerate(signal) {
      const store = persistence()
      const snapshots = await store.list({ signal })
      const live = []
      const unreadable = []
      let empty = 0
      let children = 0
      const ids = new Set()
      const addLive = (session) => {
        ids.add(session.id)
        if (!policy().includeSubagents && isSubagentHeader(session.header)) { children += 1; return }
        if (!inputCountOf(session)) { empty += 1; return }
        live.push(liveEntry(session))
      }
      for (const session of ctx.sessions.list()) addLive(session)
      // Cold sessions are resolved after the live pass so cache hits cost no disk read at all.
      const cold = []
      for (const snapshot of snapshots) {
        signal?.throwIfAborted()
        const id = snapshot.header.id
        if (ids.has(id)) continue
        ids.add(id)
        // A previously cold session might have been opened during the scan.
        const reopened = ctx.sessions.get(id)
        if (reopened) { addLive(reopened); continue }
        if (!policy().includeSubagents && isSubagentHeader(snapshot.header)) { children += 1; continue }
        const hit = coldSummaryCache.get(id)
        cold.push({
          id,
          revision: snapshot.revision,
          summary: hit !== undefined && hit.revision === snapshot.revision ? hit.summary : undefined,
          error: undefined,
        })
      }
      const pending = cold.filter((item) => item.summary === undefined)
      let cursor = 0
      const worker = async () => {
        for (;;) {
          const position = cursor
          cursor += 1
          if (position >= pending.length) return
          const item = pending[position]
          signal?.throwIfAborted()
          let handle
          try {
            handle = await store.open(item.id, 'read', { signal })
            const { events } = await handle.read(0, Number.MAX_SAFE_INTEGER, { signal })
            const title = foldSessionTitle(events)
            const summary = hasTitleInput(events)
              ? { title: title?.title ?? item.id, pinned: title?.source.kind === 'user', header: handle.header }
              : null
            item.summary = summary
            rememberColdSummary(item.id, item.revision, summary)
          } catch (error) {
            if (signal?.aborted) throw error
            item.error = errorText(error)
          } finally {
            if (handle) await handle.close()
          }
        }
      }
      const width = Math.min(COLD_READ_CONCURRENCY, pending.length)
      await Promise.all(Array.from({ length: width }, () => worker()))
      const entries = [...live]
      for (const item of cold) {
        if (item.error !== undefined) { unreadable.push({ id: item.id, message: item.error }); continue }
        if (item.summary === null) { empty += 1; continue }
        entries.push({ id: item.id, ...item.summary, live: false })
      }
      return { entries, stored: snapshots.length, unreadable, empty, children }
    },

    /** Inspect just one menu target; never scan or activate other conversations. */
    async inspectTarget(sessionId, signal) {
      signal?.throwIfAborted()
      const live = ctx.sessions.get(sessionId)
      if (live) return { ...liveEntry(live), hasInput: inputCountOf(live) > 0,
        excluded: !policy().includeSubagents && isSubagentHeader(live.header) }
      const handle = await persistence().open(sessionId, 'read', { signal })
      try {
        const { events } = await handle.read(0, Number.MAX_SAFE_INTEGER, { signal })
        const current = ctx.sessions.get(sessionId)
        if (current) return { ...liveEntry(current), hasInput: inputCountOf(current) > 0,
          excluded: !policy().includeSubagents && isSubagentHeader(current.header) }
        const title = foldSessionTitle(events)
        return { id: sessionId, title: title?.title ?? sessionId,
          pinned: title?.source.kind === 'user', live: false, header: handle.header,
          hasInput: hasTitleInput(events),
          excluded: !policy().includeSubagents && isSubagentHeader(handle.header) }
      } finally {
        await handle.close()
      }
    },

    synchronizeTitles: (signal) => synchronizeStoredTitles(ctx, signal),

    async refresh(target, { force, signal }) {
      signal?.throwIfAborted()
      const live = ctx.sessions.get(target.id)
      if (live) return refreshLive(live, 'manual', { force, signal })
      if (typeof generate !== 'function') {
        return { ok: false, error: new Error('此 DSH 版本不支持脱离主会话的标题重建。') }
      }
      let handle
      let result
      let detachedForCache
      let publication
      const captured = []
      const errors = []
      try {
        handle = await persistence().open(target.id, 'write', { signal })
        const seed = await handle.read(0, Number.MAX_SAFE_INTEGER, { signal })
        if (!policy().includeSubagents && isSubagentHeader(handle.header)) {
          result = { ok: false, skip: 'subagent' }
        } else {
          const currentTitle = foldSessionTitle(seed.events)
          const messages = titleMessages(seed.events)
          if (currentTitle?.source.kind === 'user' && !force) {
            result = { ok: false, skip: 'pinned' }
          } else if (!messages.length) {
            result = { ok: false, skip: 'no-input' }
          } else {
            // Never enter the SessionStore or construct/resume an Agent. The real
            // Session assigns/validates seq, time and payloads for both known
            // log-only events. This narrow adapter captures the helper's append
            // results without monkeypatching or accessing deprecated event readers.
            signal?.throwIfAborted()
            const detached = await restoreDetached(ctx, target.id, seed, handle, captured)
            detachedForCache = detached
            signal?.throwIfAborted()
            const session = {
              id: detached.id, header: detached.header,
              append(type, data, ...options) {
                const event = detached.append(type, data, ...options)
                captured.push(event)
                return event
              },
            }
            const routeConfig = detached.requestHeader()?.config
            const route = routeConfig?.provider && routeConfig?.model
              ? { provider: routeConfig.provider, model: routeConfig.model } : undefined
            const generated = await generate({ session, messages, currentTitle, route, signal })
            signal?.throwIfAborted()
            const sourceSeqs = new Set(messages.map((message) => message.seq))
            let previous = -1
            for (const seq of generated.messageSeqs ?? []) {
              if (!Number.isSafeInteger(seq) || seq <= previous || !sourceSeqs.has(seq)) {
                throw new Error('标题生成器返回了无效的来源消息序号。')
              }
              previous = seq
            }
            if (!(generated.messageSeqs?.length > 0)) throw new Error('标题缺少来源消息。')
            if (generated.model && (!generated.model.provider || !generated.model.model)) {
              throw new Error('标题模型路由无效。')
            }
            // Conservative cold-write cap matches the shipped base title service.
            const title = normalizeSessionTitle(generated.title, 80)
            if (!title) throw new Error('标题生成器返回了空标题。')
            const event = session.append('session/title', {
              title, messageSeqs: [...generated.messageSeqs],
              source: { kind: 'provider', provider: SessionTitleProviderId('session-title-studio'),
                ...(generated.model ? { model: generated.model } : {}) },
            })
            result = { ok: true, snapshot: { ...event.data, eventSeq: event.seq, updatedAt: event.time } }
          }
        }
      } catch (error) {
        if (error?.name === 'SessionAlreadyOwnedError') {
          const becameLive = ctx.sessions.get(target.id)
          return becameLive ? refreshLive(becameLive, 'manual', { force, signal })
            : { ok: false, skip: 'owned-elsewhere' }
        }
        errors.push(error)
      } finally {
        // Keep the request audit on model failure/cancellation too. Flush/close
        // deliberately do not inherit an already-aborted network signal.
        try {
          if (handle && captured.length) {
            await handle.append(captured)
            await handle.flush()
            if (result?.ok && detachedForCache) {
              publication = await prepareTitlePublication(ctx, detachedForCache)
            }
          }
        } catch (error) { errors.push(error) }
        finally {
          try { if (handle) await handle.close() } catch (error) { errors.push(error) }
        }
      }
      if (errors.length) {
        return { ok: false, error: errors.length === 1 ? errors[0]
          : new Error(errors.map(errorText).join('; ')) }
      }
      if (result?.ok && publication) {
        const warnings = [...publication.warnings]
        try { publication.publish?.() }
        catch (error) { warnings.push(`标题已保存，但侧栏通知失败：${errorText(error)}`) }
        if (warnings.length) {
          result.warnings = warnings
          ctx.logger?.warn?.(warnings.join('; '))
        }
      }
      return result ?? { ok: false, skip: 'no-input' }
    },
  }
}
