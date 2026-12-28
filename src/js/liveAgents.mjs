// The home panel can mount after the footer's first presence heartbeat.
let count = '—'
const listeners = new Set()

export const liveAgents = () => count

export function subscribeAgents(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function publishAgents(text) {
  if (count === text) return
  count = text
  for (const listener of listeners) listener()
}
