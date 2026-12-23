import assert from 'node:assert/strict'
import { test } from 'node:test'
import { approach, pacer, pull, sharpness } from '../src/js/frames.mjs'

// Pictures drawn per second on a display with this refresh rate.
function drawn(hz, late = () => 0) {
  const due = pacer()
  let count = 0
  const times = []
  for (let i = 0, now = 1000; i < hz * 4; i++) {
    now += (1000 / hz) * (1 + late(i))
    if (!due(now)) continue
    times.push(now)
    if (now >= 3000 && now < 5000) count++
  }
  return { rate: count / 2, times }
}

test('every display gets its own refresh rate, and at least 120 pictures a second if it can', () => {
  for (const hz of [30, 60, 75, 90, 120, 144, 165, 170, 200, 230]) {
    assert.ok(Math.abs(drawn(hz).rate - hz) <= 1, hz + ' Hz')
  }
  for (const hz of [239.76, 240, 260, 300, 360, 480, 540]) {
    const { rate, times } = drawn(hz)
    assert.ok(rate >= 119 && rate < 240, hz + ' Hz drew ' + rate)
    const gaps = times.slice(20).map((time, i) => time - times[19 + i])
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.01, hz + ' Hz is uneven')
  }
})

test('a busy moment does not lower the rate afterwards', () => {
  // Every fortieth frame arrives three refreshes late.
  assert.ok(drawn(120, (i) => (i % 40 ? 0 : 3)).rate > 108)
  assert.ok(drawn(260, (i) => (i % 40 ? 0 : 3)).rate > 112)
})

// Draw for some seconds on a display with this refresh rate. `cost` is the
// time one picture takes at a share of the full resolution.
function drawnShares(hz, cost, seconds = 12) {
  const detail = sharpness()
  const shares = [1]
  for (let now = 1000; now < 1000 + seconds * 1000; ) {
    const share = shares.at(-1)
    now += Math.ceil(cost(share, now) / (1000 / hz) - 1e-6) * (1000 / hz)
    const next = detail(now)
    if (next !== share) shares.push(next)
  }
  return shares
}

test('slow computers get coarser pictures, and only if that makes them faster', () => {
  const area = (ms) => (share) => ms * share * share
  assert.deepEqual(drawnShares(60, area(4)), [1])
  assert.deepEqual(drawnShares(170, area(12)), [1])
  assert.deepEqual(drawnShares(60, area(34)), [1, 0.66])
  assert.deepEqual(drawnShares(60, area(90)), [1, 0.66, 0.45])
  // Thirty pictures a second whatever they cost: a slow display or a power saving mode.
  assert.deepEqual(drawnShares(30, area(4)), [1, 0.66, 1])
  // The time does not depend on the size of the picture.
  assert.deepEqual(
    drawnShares(60, () => 40),
    [1, 0.66, 1],
  )
  // Busy for two seconds while the page loads.
  assert.deepEqual(
    drawnShares(60, (share, now) => (now < 3000 ? 60 : 5)),
    [1],
  )
})

test('approach covers the same distance at any frame rate and lands exactly', () => {
  const run = (fps) => {
    let value = 0
    for (let i = 0; i < fps * 0.3; i++) value = approach(value, 10, 1 / fps, 9, 0.001)
    return value
  }
  for (const fps of [30, 60, 120, 240]) assert.ok(Math.abs(run(fps) - run(600)) < 1e-9)
  let value = 0
  for (let i = 0; i < 400; i++) value = approach(value, 1, 1 / 120, 9, 0.002)
  assert.equal(value, 1)
})

test('a step arrives without overshoot and takes the same path at any frame rate', () => {
  const run = (fps, seconds) => {
    let position = 0,
      velocity = 0
    for (let i = 0; i < fps * seconds; i++) {
      ;[position, velocity] = pull(position, velocity, 40, 1 / fps)
      assert.ok(position <= 40)
    }
    return position
  }
  for (const seconds of [0.2, 0.6, 1]) {
    for (const fps of [30, 60, 120, 240]) assert.ok(Math.abs(run(fps, seconds) - run(480, seconds)) < 1e-6)
  }
  assert.ok(40 - run(60, 2) < 0.02)
})
