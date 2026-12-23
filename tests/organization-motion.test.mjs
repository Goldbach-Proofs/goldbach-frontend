import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountDome, mountOrbit } from '../src/js/dome.mjs'

// A 200 px drag turns exactly one seat. Drive pointer samples independently
// from frame times so a fast mouse and a slow display are both reproducible.
function gallery(t, mount = mountOrbit) {
  const frames = new Map()
  const before = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame]
  let id = 0
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++id, callback)
    return id
  }
  globalThis.cancelAnimationFrame = (key) => frames.delete(key)
  const stage = new EventTarget()
  const turn = { style: {} }
  const seats = Array.from({ length: 10 }, () => ({ style: {}, querySelector: () => ({ style: {} }) }))
  const ring = { animate: () => ({ currentTime: 0, pause() {}, cancel() {} }) }
  stage.dataset = {}
  stage.hasAttribute = (key) => key.slice(5) in stage.dataset
  stage.querySelector = () => turn
  stage.querySelectorAll = (key) => ({ '.orbit-seat': seats, '.orbit-bead': [], '.dome-ring': [ring] })[key]
  stage.setPointerCapture = () => {}
  const reports = []
  const engine = mount(stage, { step: 36, radius: 1000 / Math.PI, tilt: 11 }, (next) => reports.push(next))
  t.after(() => {
    engine.destroy()
    ;[globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = before
    assert.equal(frames.size, 0)
  })
  function pointer(type, clientX, timeStamp, child = false) {
    const e = Object.assign(new Event(type), {
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX,
      clientY: 100,
    })
    Object.defineProperty(e, 'timeStamp', { value: timeStamp })
    if (child) Object.defineProperty(e, 'target', { value: seats[0] })
    stage.dispatchEvent(e)
  }
  function tick(now) {
    const pending = [...frames.values()]
    frames.clear()
    for (const callback of pending) callback(now)
    return engine.position()
  }
  return { engine, frames, reports, pointer, tick }
}

test('the sponsor orbit carries release speed into the next frame and settles on a seat', (t) => {
  const { engine, pointer, tick, frames } = gallery(t)
  pointer('pointerdown', 500, 0)
  pointer('pointermove', 440, 30)
  pointer('pointermove', 380, 60)
  const atRelease = tick(60)
  assert.ok(Math.abs(atRelease - 0.6) < 1e-6)
  pointer('pointerup', 380, 60)
  assert.equal(engine.position(), atRelease)
  // 2 px/ms before release should carry the card about 20 px in 10 ms.
  const distance = (tick(70) - atRelease) * 200
  assert.ok(distance > 18 && distance < 22, String(distance))
  for (let now = 80; now <= 2100; now += 10) tick(now)
  assert.equal(engine.position(), 3)
  assert.equal(frames.size, 0)
})

test('a second swipe starts from the moving orbit, and a held release has no throw', (t) => {
  const { engine, pointer, tick } = gallery(t)
  engine.by(1)
  tick(10)
  const partial = tick(40)
  assert.ok(partial > 0 && partial < 0.5)
  pointer('pointerdown', 300, 40)
  pointer('pointermove', 340, 60)
  assert.ok(Math.abs(tick(60) - partial + 0.2) < 1e-6)
  pointer('pointerup', 340, 200)
  for (let now = 210; now <= 2100; now += 10) tick(now)
  assert.equal(Math.abs(engine.position()), 0)
})

test('the last direction wins on reversal, and cancelled drags do not launch', (t) => {
  const { engine, pointer, tick } = gallery(t)
  pointer('pointerdown', 500, 0)
  pointer('pointermove', 300, 40)
  pointer('lostpointercapture', 300, 41, true)
  assert.equal(engine.dragging(), true)
  pointer('pointermove', 340, 60)
  const place = tick(60)
  pointer('pointerup', 340, 60)
  assert.ok(tick(70) < place)
  pointer('pointerdown', 340, 70)
  pointer('pointermove', 20, 95)
  const nearest = Math.round(tick(95))
  pointer('lostpointercapture', 20, 95)
  engine.freeze()
  assert.equal(engine.position(), nearest)
})

test('dome drag batches input per frame and only reports changes of front seat', (t) => {
  const { pointer, tick, frames, reports } = gallery(t, mountDome)
  pointer('pointerdown', 500, 0)
  for (let i = 1; i <= 40; i++) pointer('pointermove', 500 - i * 2, i)
  assert.equal(frames.size, 1)
  assert.ok(Math.abs(tick(40) - 0.4) < 1e-6)
  assert.equal(frames.size, 0)
  assert.deepEqual(reports, [[0]])
  pointer('pointermove', 300, 50)
  tick(50)
  assert.deepEqual(reports, [[0], [1]])
  pointer('pointercancel', 300, 60)
  assert.ok(Math.abs(tick(70) - 1) < 1e-6)
  assert.equal(frames.size, 0)
})
