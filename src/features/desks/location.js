import { useLayoutEffect, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { route } from '../../js/routes.mjs'
import { lastPress, point } from '../../js/origin.mjs'
import { markHeading, motionEnabled } from './feedback'
import { scrollMemory, transitionKind } from './transition.mjs'
import { libraryParams } from './workspace.mjs'

const changed = 'goldbach:navigate'
const mainSite = route.page === 'desk' && !route.topic
const listeners = new Set()
const positions = scrollMemory()
const presses = new Map() // where each history entry was left
let href = location.href
let entry = window.navigation?.currentEntry
let destination = href
let restoreY
let moving

// Keep one location snapshot for the masthead, tabs and body. Browser history
// remains native. Coalesce popstate + hashchange and cancel superseded frames.
function update() {
  const target = location.href
  if (destination === target) return
  destination = target
  const root = document.documentElement
  const before = new URL(href),
    after = new URL(target)
  const nextEntry = window.navigation?.currentEntry
  const back = nextEntry?.index < entry?.index
  const kind = mainSite ? transitionKind(before, after, back) : ''
  if (back && !kind && libraryParams(before.hash).lemma) stay()
  const previous = positions.read(nextEntry?.key)
  const press = lastPress()
  if (press && entry) presses.set(entry.key, point(press))
  const origin = back ? presses.get(nextEntry.key) : press && point(press)
  moving?.skipTransition()
  moving = undefined
  settle()
  const apply = () => {
    if (destination !== target || href === target) return
    href = target
    entry = nextEntry
    restoreY = kind ? previous : undefined
    for (const notify of listeners) notify()
  }
  if (
    !kind ||
    !document.startViewTransition ||
    document.hidden ||
    root.hasAttribute('data-theme-reveal') ||
    document.querySelector('dialog[open],.prelude[data-still="true"]') ||
    !motionEnabled()
  ) {
    apply()
    return
  }
  root.dataset.deskShift = kind
  if (origin) root.style.setProperty('--origin', origin)
  const view = document.startViewTransition(() => flushSync(apply))
  // Interrupting an uncaptured frame rejects ready, even though finished resolves.
  view.ready.catch(() => {})
  moving = view
  function cleanup() {
    if (moving !== view) return
    moving = undefined
    settle()
  }
  view.finished.then(cleanup, cleanup)
}

// The list behind a detail has not moved. Chrome would still answer the first
// step back to a plain #library by scrolling up to the start of that section.
function stay() {
  history.scrollRestoration = 'manual'
  requestAnimationFrame(() => (history.scrollRestoration = 'auto'))
}

function settle() {
  delete document.documentElement.dataset.deskShift
  document.documentElement.style.removeProperty('--origin')
}

function remember() {
  if (entry && location.href === href && window.navigation.currentEntry?.key === entry.key)
    positions.save(entry.key, window.scrollY)
}
function subscribe(notify) {
  if (!listeners.size) {
    window.addEventListener('hashchange', update)
    window.addEventListener('popstate', update)
    window.addEventListener(changed, update)
    if (mainSite) window.addEventListener('scroll', remember, { passive: true })
  }
  listeners.add(notify)
  update()
  return () => {
    listeners.delete(notify)
    if (listeners.size) return
    window.removeEventListener('hashchange', update)
    window.removeEventListener('popstate', update)
    window.removeEventListener(changed, update)
    window.removeEventListener('scroll', remember)
  }
}

export function useLocation() {
  return useSyncExternalStore(subscribe, () => href)
}

export function restoringPosition() {
  return restoreY !== undefined && location.href === href
}

// Lazy pages may be shorter than the saved position for the first frame.
// Stop as soon as the content fits, the reader interacts, or the URL changes.
function restore(main, y) {
  const controller = new AbortController()
  const watcher = new ResizeObserver(place)
  const timeout = setTimeout(stop, 1800)
  function stop() {
    clearTimeout(timeout)
    controller.abort()
    watcher.disconnect()
  }
  function place() {
    if (!restoringPosition()) return stop()
    window.scrollTo({ top: y, behavior: 'instant' })
    if (Math.abs(window.scrollY - y) < 2) stop()
  }
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart'])
    window.addEventListener(type, stop, { passive: true, signal: controller.signal })
  watcher.observe(main)
  place()
  return stop
}

// Never put private session data into history. Only the public view state
// belongs in the fragment. Replace typed searches instead of recording each key.
export function navigate(hash, detail = false) {
  const url = new URL(location.href)
  url.searchParams.delete('lemma')
  url.hash = hash
  if (detail) history.pushState({ fromLibrary: true }, '', url)
  else history.replaceState(null, '', url)
  window.dispatchEvent(new Event(changed))
}

export function useSectionFocus(section, hash) {
  useLayoutEffect(() => {
    const main = document.getElementById('main')
    if (!main) return
    if (!document.querySelector('dialog[open]')) main.focus({ preventScroll: true })
    if (location.hash.startsWith('#route=')) return
    if (restoringPosition()) return restore(main, restoreY)
    // A browser's default fragment scroll can run after the layout effect.
    // A new section must start with its tabs and title still in view.
    const start = () => window.scrollTo({ top: 0, behavior: 'instant' })
    start()
    // The prelude handles initial placement. A second reset would interrupt
    // the first user-initiated scroll or direct chapter selection.
    if (section === 'top') return
    const frame = requestAnimationFrame(start)
    return () => cancelAnimationFrame(frame)
  }, [section])
  useLayoutEffect(() => {
    // Keep the map's own route stack and the library's filter state intact.
    if (restoringPosition() || !hash || hash.startsWith('#route=') || hash.startsWith('#library?')) return
    const target = hash === '#share-card' ? 'rankings' : hash.slice(1)
    if (target === section || target === 'top') return
    // A cold board link can arrive before either lazy chunk. The sticky
    // introduction also needs its full scroll track before measuring the anchor.
    if (section === 'top' && ['rankings', 'site-rankings', 'donations'].includes(target)) {
      const main = document.getElementById('main')
      const locate = () => {
        const node = document.getElementById(target)
        if (
          !node ||
          main.querySelector('.prelude-pending, .prelude:not([data-fitted])') ||
          !node.querySelector('.home-board-toggle[aria-expanded="true"]')
        )
          return
        observer.disconnect()
        node.scrollIntoView({ behavior: 'instant', block: 'start' })
        markHeading(node)
      }
      const observer = new MutationObserver(locate)
      observer.observe(main, {
        childList: true,
        subtree: true,
        attributeFilter: ['aria-expanded', 'data-fitted'],
      })
      locate()
      return () => observer.disconnect()
    }
    const frame = requestAnimationFrame(() => {
      const node = document.getElementById(target)
      if (!node) return
      const panel = node.closest('details')
      if (panel) panel.open = true
      node.scrollIntoView({ behavior: 'instant', block: 'start' })
      markHeading(node)
      if (node.matches('input, [tabindex="-1"]')) node.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [section, hash])
}
