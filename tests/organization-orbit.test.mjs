import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountOrbit } from '../src/js/dome.mjs'

test('orbit reuses labels on stable seats and repaints a replaced link at the same opacity', (t) => {
  let frame, orbit
  const before = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame]
  globalThis.requestAnimationFrame = (fn) => {
    frame = fn
    return 1
  }
  globalThis.cancelAnimationFrame = () => {
    frame = null
  }
  t.after(() => {
    orbit?.destroy()
    ;[globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = before
  })

  let queries = 0
  const plate = () => {
    const node = {}
    node.label = { parentElement: node, style: {} }
    return node
  }
  const seats = Array.from({ length: 7 }, () => ({
    firstElementChild: plate(),
    style: {},
    querySelector() {
      queries++
      return this.firstElementChild.label
    },
  }))
  const stage = new EventTarget()
  stage.dataset = {}
  stage.querySelectorAll = (selector) => (selector === '.orbit-seat' ? seats : [])
  orbit = mountOrbit(stage, { step: 360 / 7, tilt: 10, radius: 600 }, () => {})

  orbit.by(1)
  frame(10)
  const old = seats[0].firstElementChild
  assert.equal(old.label.style.opacity, '1.000')
  assert.equal(queries, seats.length)
  // A new organization without a website renders a span instead of a link.
  seats[0].firstElementChild = plate()
  frame(20)
  assert.equal(seats[0].firstElementChild.label.style.opacity, '1.000')
  assert.equal(queries, seats.length + 1)
  orbit.freeze()
  assert.equal(seats[1].firstElementChild.label.style.opacity, '1.000')
  assert.equal(seats[0].style.pointerEvents, '')
  assert.equal(seats[4].style.pointerEvents, 'none')
  assert.equal(old.label.style.opacity, '1.000')
  assert.equal(queries, seats.length + 1)
})
