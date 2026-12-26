import { useSyncExternalStore } from 'react'
import { Failure } from './Common'

// Route changes already have their own visual transition and placeholder.
// Render the module as soon as its import settles, without a second
// Suspense reveal delay. Only JS modules are shared, never API results.
export function moduleSlot(importModule) {
  let request
  let result
  const snapshot = () => result
  const preload = () =>
    (request ??= importModule().then(
      (module) => {
        result = module
      },
      () => {
        result = null
      },
    ))

  function subscribe(notify) {
    let active = true
    if (result === undefined)
      preload().then(() => {
        if (active) notify()
      })
    return () => {
      active = false
    }
  }

  function Slot({ children, fallback, failure }) {
    const module = useSyncExternalStore(subscribe, snapshot)
    if (module === undefined) return fallback
    // A failed module URL may be cached by the browser until a reload.
    if (!module) return failure ?? <Failure query={{ refetch: () => location.reload() }} />
    return children(module)
  }
  Slot.preload = preload
  return Slot
}
