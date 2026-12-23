// The selected mode and the effective rendering budget are separate. Only
// the selection is stored. No GPU probing, device identifiers or telemetry.
const key = 'goldbach-effects'
const modes = ['auto', 'high', 'balanced', 'low']

// Browsers expose coarse, sometimes incomplete hints. Never treat a missing
// value as zero, or assume a fast machine just because its screen is big.
export function hardwareLevel({ hardwareConcurrency: cores, deviceMemory: memory } = {}) {
  const known = [cores, memory].filter((value) => Number.isFinite(value) && value > 0)
  if (!known.length) return 'balanced'
  if (Math.min(...known) <= 2) return 'low'
  if (Math.min(...known) <= 4) return 'balanced'
  return 'high'
}

export function resolveEffects(mode, hardware, reduced, saveData) {
  if (reduced) return 'low'
  if (mode === 'auto') return saveData ? 'low' : hardware
  return mode
}

const browser = typeof window !== 'undefined' ? window : null
const root = browser?.document?.documentElement
const system = browser?.matchMedia?.('(prefers-reduced-motion: reduce)')
const network = browser?.navigator?.connection
const listeners = new Set()
let snapshot
let saved = true

function readMode() {
  try {
    const mode = browser?.localStorage.getItem(key)
    return modes.includes(mode) ? mode : 'auto'
  } catch {
    return snapshot?.mode ?? 'auto'
  }
}

function update(mode) {
  const hardware = hardwareLevel(browser?.navigator)
  const reduced = Boolean(system?.matches)
  const saveData = Boolean(network?.saveData)
  const level = resolveEffects(mode, hardware, reduced, saveData)
  const next = { mode, hardware, reduced, saveData, level, saved }
  if (snapshot && Object.keys(next).every((k) => snapshot[k] === next[k])) return
  snapshot = next
  if (root?.dataset) {
    root.dataset.effects = level
    root.dataset.effectsMode = mode
  }
  for (const notify of listeners) notify()
}

export function setEffectsMode(mode) {
  if (!modes.includes(mode)) return
  try {
    if (mode === 'auto') browser.localStorage.removeItem(key)
    else browser.localStorage.setItem(key, mode)
    saved = true
  } catch {
    // The current tab can still switch quality when storage is unavailable.
    saved = false
  }
  update(mode)
}

export const effectsState = () => snapshot
export const effectsLevel = () => snapshot.level
export function subscribeEffects(notify) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

// Run before the first React render. A restored page can have missed storage
// events while it was frozen in the back/forward cache.
update(readMode())
if (root && browser.addEventListener) {
  const refresh = () => update(snapshot.mode)
  system?.addEventListener?.('change', refresh)
  network?.addEventListener?.('change', refresh)
  browser.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return
    saved = true
    update(readMode())
  })
  browser.addEventListener('pageshow', (event) => {
    if (event.persisted) update(saved ? readMode() : snapshot.mode)
  })
}
