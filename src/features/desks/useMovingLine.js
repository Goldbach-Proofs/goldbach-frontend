import { useLayoutEffect, useRef } from 'react'

// The link remains the source of truth. One presentational underline follows
// mouse or keyboard intent, then returns to the current page or chapter.
export function useMovingLine(value, group) {
  const ref = useRef(null)
  const reset = useRef(null)
  // Chapters and sibling tabs share their links. Only switching groups
  // replaces them, so keep the observer and input listeners until then.
  useLayoutEffect(() => {
    const row = ref.current
    if (!row) return
    const items = Array.from(row.querySelectorAll(':scope > :is(a,button)'))
    const controller = new AbortController()
    const options = { signal: controller.signal }
    let preview = null
    function draw() {
      const item =
        preview ??
        items.find((el) => el.matches('[aria-expanded="true"]')) ??
        items.find((el) => el.matches('[aria-current],.is-current'))
      const box = item?.getBoundingClientRect()
      const parent = box?.width && row.getBoundingClientRect()
      row.toggleAttribute(
        'data-previewing',
        !!preview && !preview.matches('[aria-current],.is-current,[aria-expanded="true"]'),
      )
      row.toggleAttribute('data-line', !!parent)
      if (!parent) return
      const x = box.left - parent.left,
        y = box.bottom - parent.top - 2
      row.style.setProperty('--runner', `translate3d(${x}px,${y}px,0) scaleX(${box.width})`)
    }
    function restore() {
      preview = items.find((el) => el.matches(':focus-visible')) ?? null
      draw()
    }
    // The first observer delivery already runs after layout and before paint.
    // Avoid forcing layout of the new page during the React mount itself.
    let measured = false
    const observer = new ResizeObserver(() => {
      measured = true
      draw()
    })
    observer.observe(row)
    for (const item of items) {
      observer.observe(item)
      item.addEventListener(
        'pointerenter',
        (e) => {
          if (e.pointerType === 'mouse') {
            preview = item
            draw()
          }
        },
        options,
      )
      item.addEventListener('focus', restore, options)
    }
    row.addEventListener('pointerleave', restore, options)
    row.addEventListener(
      'focusout',
      () =>
        queueMicrotask(() => {
          if (!controller.signal.aborted) restore()
        }),
      options,
    )
    reset.current = () => {
      preview = null
      if (measured) draw()
    }
    return () => {
      reset.current = null
      controller.abort()
      row.removeAttribute('data-previewing')
      observer.disconnect()
    }
  }, [group])
  useLayoutEffect(() => {
    reset.current?.()
  }, [group, value])
  return ref
}
