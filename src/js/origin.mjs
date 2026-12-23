// Pages and dialogs open out of the place the reader pressed, and close
// towards it. Keep the last press for the moment it takes to act on it.
import { effectsLevel } from './effects.mjs'

const key = 'goldbach-press:'
const centre = (box) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
let last

if (typeof window !== 'undefined') {
  const quietly = { capture: true, passive: true }
  window.addEventListener('keydown', () => (last = undefined), quietly)
  window.addEventListener(
    'click',
    (event) => {
      // The keyboard presses a control, not a point.
      const box = !event.detail && event.target.getBoundingClientRect?.()
      const at = box ? centre(box) : { x: event.clientX, y: event.clientY }
      last = { ...at, time: performance.now() }
    },
    quietly,
  )
  // The next document reads this in preferences.js before its first frame.
  window.addEventListener('pageswap', (event) => {
    if (!event.viewTransition) return
    if (effectsLevel() === 'low') {
      event.viewTransition.ready.catch(() => {})
      event.viewTransition.skipTransition()
      return
    }
    document.documentElement.dataset.pageShift = 'leaving'
    const press = lastPress()
    const entry = window.navigation?.currentEntry
    if (!press || !entry) return
    try {
      sessionStorage.setItem(key + entry.key, point(press))
    } catch {}
  })
}

export function lastPress() {
  return last && performance.now() - last.time < 1200 ? last : null
}

export function point({ x, y }, left = 0, top = 0) {
  return Math.round(x - left) + 'px ' + Math.round(y - top) + 'px'
}

// A dialog grows out of the control that opened it and goes back there.
export function openDialog(el, source = document.activeElement) {
  const box = source?.getBoundingClientRect()
  const known = box?.width && source !== document.body && source.id !== 'main'
  const from = lastPress() ?? (known ? centre(box) : null)
  el.showModal()
  // Offsets leave out the scale the entrance starts from.
  if (from) el.style.setProperty('--at', point(from, el.offsetLeft, el.offsetTop))
  else el.style.removeProperty('--at')
}
