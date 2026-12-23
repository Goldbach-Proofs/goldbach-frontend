import { useLayoutEffect, useRef, useState } from 'react'
import { motionEnabled } from './feedback'

// Entrances and exits for content that React adds and removes at once.
const settle = 'cubic-bezier(.2,.75,.25,1)'

// Keep the last value for as long as its exit takes. The same element stays in
// the page, so a panel that is closing can turn back.
export function useLinger(value, ms) {
  const last = useRef(value)
  const [gone, setGone] = useState(!value)
  const present = !!value
  if (present) last.current = value
  useLayoutEffect(() => {
    if (present || !ms) {
      setGone(!present)
      return
    }
    const timer = setTimeout(() => setGone(true), ms)
    return () => clearTimeout(timer)
  }, [present, ms])
  return value || (gone || !ms ? null : last.current)
}

// Give a new element its starting place without a transition towards it.
export function place(el, put) {
  el.dataset.still = ''
  put()
  void el.offsetWidth
  delete el.dataset.still
}

// Let parts of a panel arrive one after another.
export function arrive(parts, { x = 0, y = 10, delay = 0 } = {}) {
  if (!motionEnabled()) return
  parts
    .slice(0, 9)
    .forEach((el, i) =>
      el.animate(
        { opacity: [0, 1], translate: [`${x}px ${y}px`, '0 0'] },
        { duration: 340, delay: delay + i * 32, easing: settle, fill: 'backwards' },
      ),
    )
}

// Put an element that React has already replaced back over its successor.
export function retire(el, parent, { x = 0, y = -8, duration = 150 } = {}) {
  if (!motionEnabled()) return
  el.inert = true
  el.setAttribute('aria-hidden', 'true')
  el.classList.add('is-leaving')
  parent.append(el)
  const run = el.animate(
    { opacity: [1, 0], translate: ['0 0', `${x}px ${y}px`] },
    { duration, easing: 'ease-in', fill: 'forwards' },
  )
  run.onfinish = run.oncancel = () => el.remove()
}

// The same for a whole panel when it closes. `leave` starts the exit and
// returns its animation, or nothing to let the panel disappear at once.
export function useFarewell(ref, leave) {
  const latest = useRef(leave)
  latest.current = leave
  useLayoutEffect(() => {
    const el = ref.current
    const parent = el.parentNode
    return () => {
      const scrolled = [el, ...el.querySelectorAll('*')]
        .filter((node) => node.scrollTop)
        .map((node) => [node, node.scrollTop])
      queueMicrotask(() => {
        if (el.isConnected || !parent.isConnected || !motionEnabled()) return
        el.inert = true
        el.classList.add('is-leaving')
        parent.append(el)
        for (const [node, top] of scrolled) node.scrollTop = top
        const run = latest.current(el)
        if (!run) {
          el.remove()
          return
        }
        run.onfinish = run.oncancel = () => el.remove()
      })
    }
  }, [])
}
