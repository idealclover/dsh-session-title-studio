// Keep fixtures independent of the plugin's restore adapter. Exercise the
// installed Host's own creation, readback and live Store APIs in both eras.
import * as core from '@deepseek-ai/dsh-session'

const modern = !core.Session?.fromRestore
const store = modern ? await import('@deepseek-ai/dsh-session-store') : core
const data = modern ? await import('@deepseek-ai/dsh-session-data') : undefined
export const SessionStore = store.SessionStore
export const stateMap = typeof data?.ArraySessionData.prototype.getState === 'function'

export async function mountSessionData(ctx) {
  if (!stateMap) return
  const { PersistedSessionDataService } = await import('@deepseek-ai/dsh-session-data-persisted')
  await ctx.plugin(PersistedSessionDataService)
}

function memory(header, events = [], service) {
  return new data.ArraySessionData(core.checkSessionLog(header.id, header, events, 0, 'snapshot'), service)
}

export function createSession(id, meta = {}) {
  if (modern) return store.Session.fromData(memory(core.buildSessionHeader(id, meta)), { mode: 'create' })
  return store.Session.create(id, undefined, {
    version: core.SESSION_FORMAT_VERSION, id, createdAt: Date.now(), isSeeded: false, ...meta,
  })
}

export function restoreSession(header, events) {
  return modern ? store.Session.fromData(memory(header, events), { mode: 'restore' })
    : store.Session.fromRestore(header.id, events, header, 0, 'shared-frozen', [])
}

export function createLiveSession(ctx, id) {
  if (!modern) return ctx.sessions.create(id)
  const session = ctx.sessions.prepare(memory(core.buildSessionHeader(id), [], ctx.get('sessionData')), { mode: 'create' })
  ctx.effect(() => ctx.sessions.enter(session))
  ctx.sessions.announce(session)
  return session
}
