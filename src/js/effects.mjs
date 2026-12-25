// Always render at full quality unless the OS requests reduced motion.
// Ignore legacy quality selections, including those left by other tabs.
const browser = typeof window !== 'undefined' ? window : null
const system = browser?.matchMedia?.('(prefers-reduced-motion: reduce)')
const listeners = new Set()
let level

function update() {
  const next = system?.matches ? 'low' : 'high'
  if (level === next) return
  level = next
  const root = browser?.document?.documentElement
  if (root?.dataset) root.dataset.effects = level
  for (const notify of listeners) notify()
}

export const effectsLevel = () => level
export function subscribeEffects(notify) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

update()
system?.addEventListener?.('change', update)
browser?.addEventListener?.('pageshow', update)
