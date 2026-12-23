import { useLayoutEffect, useRef, useState } from 'react'

export function motionEnabled() {
  return !matchMedia('(prefers-reduced-motion: reduce)').matches
}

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
    const timer = setTimeout(() => hold(value), 190)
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

export function setDialogOrigin(el, source) {
  const rect = source?.getBoundingClientRect()
  const valid = rect && source !== document.body && source.id !== 'main' && rect.height && rect.width
  const x = valid ? rect.left + rect.width / 2 : innerWidth / 2
  const y = valid ? rect.top + rect.height / 2 : innerHeight / 2
  const offset = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 12) + 'px'
  el.style.setProperty('--from-x', offset((2 * x) / innerWidth - 1))
  el.style.setProperty('--from-y', offset((2 * y) / innerHeight - 1))
  el.style.setProperty(
    '--from-at',
    Math.round((x / innerWidth) * 100) + '% ' + Math.round((y / innerHeight) * 100) + '%',
  )
}

// The last committed page is useful while paging (including failed requests).
// Never carry results into a different filter or a different desk.
export function useRetainedPage(data, scope) {
  const [previous, save] = useState(null)
  useLayoutEffect(() => {
    save((last) => (data ? { data, scope } : last?.scope === scope ? last : null))
  }, [data, scope])
  return data ?? (previous && previous.scope === scope ? previous.data : undefined)
}

// Fade only the list body, and only when its actual displayed page changes.
export function useListChange(page) {
  const body = useRef(null)
  const last = useRef(page)
  useLayoutEffect(() => {
    const changed = last.current != null && page != null && last.current !== page
    last.current = page
    if (!changed || !body.current || !motionEnabled()) return
    const animation = body.current.animate?.([{ opacity: 0.58 }, { opacity: 1 }], {
      duration: 180,
      easing: 'ease-out',
    })
    return () => animation?.cancel()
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
  setDialogOrigin(ref.current, origin)
  ref.current.showModal()
  ref.current.addEventListener(
    'close',
    () => {
      if (!ref.current?.open && origin.isConnected && document.activeElement === origin) markReturn(origin)
    },
    { once: true },
  )
}
