// Pointer accents are local to the links that use them. No document-level
// pointermove or React state updates while the home canvas is drawing.
import { effectsLevel } from '../../js/effects.mjs'

const frames = new WeakMap()
function precise(event) {
  return (
    event.pointerType === 'mouse' &&
    effectsLevel() === 'high' &&
    matchMedia('(hover:hover) and (pointer:fine)').matches &&
    !document.querySelector('.prelude[data-still=true]')
  )
}

export function enterAction(event) {
  if (!precise(event)) return
  const el = event.currentTarget
  const rect = el.getBoundingClientRect()
  el.dataset.sweep = event.clientX < rect.left + rect.width / 2 ? 'forward' : 'back'
}
export function leaveAction(event) {
  delete event.currentTarget.dataset.sweep
}

export function lightBorder(event) {
  if (!precise(event)) return
  const { currentTarget: node, clientX, clientY } = event
  cancelAnimationFrame(frames.get(node))
  frames.set(
    node,
    requestAnimationFrame(() => {
      if (!node.isConnected || effectsLevel() !== 'high') return
      const rect = node.getBoundingClientRect()
      node.style.setProperty('--edge-x', Math.round(clientX - rect.left) + 'px')
      node.style.setProperty('--edge-y', Math.round(clientY - rect.top) + 'px')
      node.dataset.lit = ''
      frames.delete(node)
    }),
  )
}

export function clearBorder(event) {
  const node = event.currentTarget
  cancelAnimationFrame(frames.get(node))
  frames.delete(node)
  delete node.dataset.lit
}
