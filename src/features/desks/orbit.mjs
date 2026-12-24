// Radians and seconds. Integrate the decaying angular velocity exactly so
// releasing a drag feels the same on a phone and a high-refresh-rate screen.
export function coast(velocity, dt) {
  const decay = 3.6
  const next = velocity * Math.exp(-decay * dt)
  return [(velocity - next) / decay, Math.abs(next) < 0.001 ? 0 : next]
}
const limit = (v, n) => Math.max(-n, Math.min(v, n))

/** Horizontal dragging rotates the sphere. Keep native panning and pinch zoom. */
export function bindOrbit(element, enabled) {
  let pointer = null,
    angle = 0,
    speed = 0,
    tx = 0,
    ty = 0,
    over = false,
    dragging = false
  const pose = { rotation: 0, yaw: 0, pitch: 0, light: 0 }
  const listeners = new AbortController()
  const listen = (name, fn) => element.addEventListener(name, fn, { signal: listeners.signal })
  function finish() {
    if (pointer && element.hasPointerCapture(pointer.id)) element.releasePointerCapture(pointer.id)
    pointer = null
    element.removeAttribute('data-dragging')
  }
  listen('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return
    dragging = false
    if (!enabled()) return
    const rect = element.getBoundingClientRect()
    pointer = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: e.timeStamp,
      scale: 3.85 / Math.max(1, rect.width),
    }
    speed = 0
    element.setPointerCapture(e.pointerId)
  })
  listen('pointerenter', () => {
    over = true
  })
  listen('pointerleave', () => {
    over = false
    tx = ty = 0
  })
  listen('pointermove', (e) => {
    if (!e.isPrimary || !enabled()) return
    const r = element.getBoundingClientRect()
    tx = limit((e.clientX - r.left) / r.width - 0.5, 0.5)
    ty = limit((e.clientY - r.top) / r.height - 0.5, 0.5)
    if (!pointer || e.pointerId !== pointer.id) return
    const dx = e.clientX - pointer.x
    if (!dragging) {
      if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(e.clientY - pointer.y)) return
      dragging = true
      element.dataset.dragging = ''
    }
    const increment = dx * pointer.scale
    angle += increment
    const dt = Math.max(0.008, (e.timeStamp - pointer.time) * 0.001)
    speed = limit(0.46 * speed + (0.54 * increment) / dt, 6)
    pointer.x = e.clientX
    pointer.time = e.timeStamp
  })
  listen('pointerup', (e) => {
    if (e.pointerId !== pointer?.id) return
    speed *= Math.exp(-Math.max(0, e.timeStamp - pointer.time - 25) / 53)
    finish()
  })
  function cancel(e) {
    if (e.pointerId !== pointer?.id) return
    speed = 0
    over = false
    tx = ty = 0
    finish()
  }
  listen('pointercancel', cancel)
  listen('lostpointercapture', cancel)
  listen('keydown', (e) => {
    if (!enabled() || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    speed = e.key === 'ArrowLeft' ? -3 : 3
  })
  return {
    tick(dt, animate) {
      if (!animate) {
        if (pointer) finish()
        speed = 0
        return pose
      }
      if (!pointer && speed) {
        const [distance, next] = coast(speed, dt)
        angle += distance
        speed = next
      }
      const mix = 1 - Math.exp(-dt * 8.6)
      pose.yaw += (tx - pose.yaw) * mix
      pose.pitch += (ty - pose.pitch) * mix
      pose.light += (Number(over || element.matches(':focus-visible')) - pose.light) * mix
      pose.rotation = angle + pose.yaw * 0.36
      return pose
    },
    destroy() {
      finish()
      listeners.abort()
    },
  }
}
