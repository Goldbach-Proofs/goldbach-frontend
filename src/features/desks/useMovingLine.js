import { useLayoutEffect, useRef } from 'react'

// The link remains the source of truth. One presentational underline follows
// mouse or keyboard intent, then returns to the current page or chapter.
export function useMovingLine(value) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const row = ref.current
    if (!row) return
    const items = Array.from(row.querySelectorAll(':scope > :is(a,button)'))
    const controller = new AbortController()
    const options = { signal: controller.signal }
    let preview = null
    function draw() {
      row.toggleAttribute(
        'data-previewing',
        !!preview && !preview.matches('[aria-current],.is-current,[aria-expanded="true"]'),
      )
      const item =
        preview ??
        items.find((el) => el.matches('[aria-expanded="true"]')) ??
        items.find((el) => el.matches('[aria-current],.is-current'))
      if (!item?.offsetWidth) {
        row.removeAttribute('data-line')
        return
      }
      const box = item.getBoundingClientRect()
      const parent = row.getBoundingClientRect()
      const x = box.left - parent.left,
        y = box.bottom - parent.top - 2
      row.style.setProperty('--runner', `translate3d(${x}px,${y}px,0) scaleX(${box.width})`)
      row.dataset.line = ''
    }
    function restore() {
      preview = items.find((el) => el.matches(':focus-visible')) ?? null
      draw()
    }
    const observer = new ResizeObserver(draw)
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
    draw()
    return () => {
      controller.abort()
      row.removeAttribute('data-previewing')
      observer.disconnect()
    }
  }, [value])
  return ref
}
