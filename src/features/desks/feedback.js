import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { grow, motionOK, staggerIn } from '../../js/motion.mjs'
import { openDialog } from '../../js/origin.mjs'

export const motionEnabled = motionOK

// Native close(), history and focus are immediate. Retain just the exiting
// content long enough for browsers with discrete display transitions.
export function useExitValue(value) {
  const [held, hold] = useState(value)
  useLayoutEffect(() => {
    if (value === held) return
    if (value || !motionEnabled() || !CSS.supports('transition-behavior', 'allow-discrete')) {
      hold(value)
      return
    }
    if (!held) return
    const timer = setTimeout(() => hold(value), 230)
    return () => clearTimeout(timer)
  }, [value, held])
  return value || held
}

const pulses = new WeakMap()
export function markReturn(element) {
  if (!element?.isConnected || !motionEnabled()) return
  const target = element.closest('[data-task-row],.log article,.activity-item') ?? element
  pulses.get(target)?.cancel()
  const animation = target.animate?.(
    [
      {
        boxShadow: 'inset 3px 0 var(--gold-text)',
        backgroundColor: 'color-mix(in srgb, var(--desk-gold) 20%, transparent)',
      },
      { boxShadow: 'inset 1px 0 transparent', backgroundColor: 'transparent' },
    ],
    { duration: 440, easing: 'cubic-bezier(.32,0,.36,1)' },
  )
  if (animation) pulses.set(target, animation)
}

// Only call attention to changes after the first concrete value. Avoid
// re-announcing or reanimating stable rows on a background poll.
export function useChangeMark(value) {
  const element = useRef(null)
  const last = useRef(value)
  useLayoutEffect(() => {
    if (last.current != null && value != null && last.current !== value) markReturn(element.current)
    last.current = value
  }, [value])
  return element
}

// A panel stretches to its content each time the content (a key) changes. It
// opens at its own height, so null while it is closed.
export function useGrowth(ref, content) {
  const height = useRef(0)
  const growing = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    const before = growing.current?.playState === 'running' ? el.offsetHeight : height.current
    growing.current?.cancel()
    growing.current = null
    height.current = content == null ? 0 : el.offsetHeight
    if (height.current) growing.current = grow(el, before)
  }, [content])
}

// One region of the page gives way to another and the rest stays where it is.
// kind: next, previous, grow or fade (see data-swap), or nothing to switch at once.
let swapping
export function swap(kind, change, settled) {
  const root = document.documentElement
  const apply = () => {
    flushSync(change)
    settled?.()
  }
  if (
    !kind ||
    !document.startViewTransition ||
    document.hidden ||
    !motionEnabled() ||
    root.matches('[data-desk-shift],[data-theme-reveal]') ||
    document.querySelector('dialog[open]')
  )
    return apply()
  root.dataset.swap = kind
  const view = (swapping = document.startViewTransition(apply))
  const clear = () => {
    if (swapping === view) delete root.dataset.swap
  }
  view.ready.catch(() => {})
  view.finished.then(clear, clear)
}

// The last committed page is useful while paging (including failed requests).
// Never carry results into a different filter or a different desk.
export function useRetainedPage(data, scope) {
  // Remember a committed result without scheduling another synchronous render
  // of every row on arrival. Only a later pending render needs this fallback.
  const previous = useRef(null)
  useLayoutEffect(() => {
    if (data) previous.current = { data, scope }
    else if (previous.current?.scope !== scope) previous.current = null
  }, [data, scope])
  return data ?? (previous.current?.scope === scope ? previous.current?.data : undefined)
}

// Rows settle in when the first page is ready and again when the displayed
// page changes. Polls, filters and retries replace rows in place.
export function useListChange(page, rows = ':scope > *') {
  const body = useRef(null)
  const last = useRef(null)
  useLayoutEffect(() => {
    const before = last.current
    if (page == null || page === before) return
    last.current = page
    if (body.current && motionEnabled())
      staggerIn(body.current.querySelectorAll(rows), before == null ? 0 : Math.sign(page - before))
  }, [page])
  return body
}

export function useReadingMarks(section) {
  useLayoutEffect(() => {
    if (!['research-story', 'updates'].includes(section) || !window.IntersectionObserver || !motionEnabled())
      return
    const items = document.querySelectorAll('#main :is(.story-news,.story-timeline) > li')
    const reader = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.dataset.reading = 'reached'
          reader.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    )
    for (const item of items) {
      item.dataset.reading = 'ahead'
      reader.observe(item)
    }
    return () => reader.disconnect()
  }, [section])
}

export function markHeading(node) {
  if (!node || !motionEnabled() || document.querySelector('.prelude[data-still=true]')) return
  const selector = ':is(h1,h2,h3,h4):not(.sr-only)'
  const heading = node.matches(selector) ? node : node.querySelector(selector)
  if (heading) heading.animate?.([{ color: 'var(--gold-text)' }, {}], { duration: 460, easing: 'ease-out' })
}

let topTrip
export function backToTop() {
  const main = document.getElementById('main')
  if (!main) return
  topTrip?.abort()
  const controller = new AbortController()
  topTrip = controller
  const opts = { signal: controller.signal, passive: true }
  const stop = () => controller.abort()
  const arrive = () => {
    if (window.scrollY > 1 || !main.isConnected) return
    stop()
    main.focus({ preventScroll: true })
    markHeading(main)
  }
  for (const kind of ['wheel', 'pointerdown', 'touchstart', 'keydown', 'hashchange', 'popstate'])
    window.addEventListener(kind, stop, opts)
  window.addEventListener('scroll', arrive, opts)
  const timer = setTimeout(stop, 2800)
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  const smooth = motionEnabled() && !document.querySelector('.prelude[data-still=true]')
  window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' })
  arrive()
}

export function openReading(event, ref) {
  const origin = event.currentTarget
  origin.focus({ preventScroll: true })
  openDialog(ref.current, origin)
  ref.current.addEventListener(
    'close',
    () => {
      if (!ref.current?.open && origin.isConnected && document.activeElement === origin) markReturn(origin)
    },
    { once: true },
  )
}
