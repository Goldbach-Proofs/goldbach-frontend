import assert from 'node:assert/strict'
import { test } from 'node:test'
import { domeShape, orbitShape, placeOf, ringRoster, wrap } from '../src/js/dome.mjs'

const screens = [
  [320, 118, 105],
  [390, 118, 105],
  [768, 142, 124],
  [1251, 171, 137],
  [1920, 208, 154],
  [3840, 208, 154],
]

test('rings share the organizations and no one is on screen twice', () => {
  for (const [width, card, rise] of screens) {
    for (const count of [30, 41, 60, 179, 400]) {
      const { rows, reach, seats } = domeShape({ width, card, rise, count })
      const rosters = Array.from({ length: rows }, (_, row) => ringRoster(count, rows, row))
      assert.deepEqual(
        rosters.flat().sort((a, b) => a - b),
        Array.from({ length: count }, (_, i) => i),
      )
      for (const roster of rosters) {
        for (const front of [-131, -7, 0, 1, 26, 500]) {
          const shown = Array.from({ length: seats }, (_, seat) => placeOf(seat, seats, front))
            .filter((place) => Math.abs(place - front) <= reach)
            .map((place) => roster[wrap(place, roster.length)])
          assert.equal(shown.length, 2 * reach + 1)
          assert.equal(new Set(shown).size, shown.length)
        }
      }
    }
  }
})

test('a seat takes its next organization only while it is behind the reader', () => {
  const { seats, reach } = domeShape({ width: 1440, card: 182, rise: 142, count: 179 })
  for (let seat = 0; seat < seats; seat++) {
    for (let front = -60; front < 60; front++) {
      const place = placeOf(seat, seats, front)
      assert.equal(wrap(place, seats), seat)
      if (placeOf(seat, seats, front + 1) === place) continue
      assert.ok(Math.abs(place - front) > reach && Math.abs(place + seats - front - 1) > reach)
    }
  }
})

test('neighbouring plates never touch and the last ones reach past the edge of the screen', () => {
  for (const [width, card, rise] of screens) {
    const { radius, step, reach, eye } = domeShape({ width, card, rise, count: 179 })
    const between = 2 * radius * Math.tan((step * Math.PI) / 360)
    assert.ok(between > card * 1.08 && between < card * 1.5)
    const angle = (Math.min(80, reach * step) * Math.PI) / 180
    assert.ok((radius * Math.sin(angle) * eye) / (eye - radius * (1 - Math.cos(angle))) > width / 2)
  }
  for (const [width, card] of screens) {
    for (const count of [5, 7, 13, 15]) {
      const { radius, step } = orbitShape({ width, card: card * 1.1, count })
      assert.equal(step * count, 360)
      assert.ok(radius >= card * 1.3)
    }
  }
})

test('sponsor orbit fills desktop width without clipping the front or covering its neighbours', () => {
  for (const [width, card] of [
    [320, 144],
    [768, 153],
    [1440, 190],
    [1920, 216],
    [3840, 232],
  ]) {
    for (const count of [5, 7, 13, 15]) {
      const { radius, step, tilt } = orbitShape({ width, card, count })
      const angle = (step * Math.PI) / 180
      const slope = (tilt * Math.PI) / 180
      const scale = 3.1 / (4.1 - Math.cos(angle) * Math.cos(slope))
      const gap = radius * Math.sin(angle) * scale - (card * (1 + scale)) / 2
      assert.ok(gap > card * 0.08, `${width}px, ${count} sponsors`)
      assert.ok(radius * Math.sin(slope) <= card * 0.42)
      if (width >= 1200 && width <= 1920) assert.ok((radius * 3.1) / 4.1 > width * 0.4)
    }
  }
})
