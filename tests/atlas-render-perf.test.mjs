import assert from 'node:assert/strict'
import test from 'node:test'
import { motionPaths } from '../src/js/atlas-canvas.mjs'
import { MAP_FLOW_SPEED } from '../src/js/motion.mjs'

const screen = { width: 400, height: 240 }
const home = { k: 1, x: 0, y: 0 }

function recordPaths(t) {
  const original = globalThis.Path2D
  globalThis.Path2D = class {
    moveTo(x, y) {
      this.start = [x, y]
    }
    quadraticCurveTo(...args) {
      this.curve = args
    }
  }
  t.after(() => {
    if (original) globalThis.Path2D = original
    else delete globalThis.Path2D
  })
}

// Use the same perpendicular bend as atlasLayout.
function stream(x, y, u, v, bend = 0.11) {
  return {
    tone: 'proved',
    link: {
      a: { x, y },
      b: { x: u, y: v },
      x: (x + u) / 2 - (v - y) * bend,
      y: (y + v) / 2 + (u - x) * bend,
      length: Math.hypot(u - x, v - y),
    },
  }
}

test('discarding a hidden path preserves the next curve, timing and glow at the viewport edge', (t) => {
  recordPaths(t)
  const hidden = stream(30, -90, 130, -90)
  const edge = stream(-12, 30, -12, 190)
  const crossing = stream(-2000, 80, 2400, 80, 0)
  const paths = motionPaths([hidden, edge, crossing], screen, home, true)
  assert.deepEqual(
    paths.map((p) => p.link),
    [edge.link, crossing.link],
  )
  const line = paths[1]
  assert.equal(line.phase, 2 * 0.61803)
  assert.equal(line.period, (2600 + 4400 * 4) / MAP_FLOW_SPEED)
  assert.equal(line.span, 145 / 4400)
  assert.deepEqual(line.path.start, [-2000, 80])
  assert.deepEqual(line.path.curve, [200, 80, 2400, 80])
  // At this magnification, most frames are fully outside the viewport.
  assert.ok(line.from > 0.4 && line.to < 0.6)
  assert.ok(line.from < 0.5 && line.to > 0.5)
})

test('projected windows retain both ends of every visible gradient on bent links', (t) => {
  recordPaths(t)
  const paths = Array.from({ length: 48 }, (_, i) => {
    const angle = (Math.PI * i) / 24
    const x = 300 * Math.cos(angle),
      y = 200 * Math.sin(angle)
    return stream(200 - x, 120 - y, 200 + x, 120 + y, 0.055 + ((i * 13) % 9) * 0.008)
  })
  let visible = 0
  for (const k of [1, 2.8, 8, 20]) {
    const camera = { k, x: 150 - k * 180, y: 130 - k * 100 }
    for (const highlight of [false, true]) {
      const prepared = motionPaths(paths, screen, camera, highlight)
      const byLink = new Map(prepared.map((p) => [p.link, p]))
      for (const { link } of paths) {
        const span = Math.min(0.43, (highlight ? 145 : 120) / (link.length * k))
        for (let i = 0; i <= 128; i++) {
          const s = i / 128,
            v = 1 - s
          const x = camera.x + k * (v * v * link.a.x + 2 * v * s * link.x + s * s * link.b.x)
          const y = camera.y + k * (v * v * link.a.y + 2 * v * s * link.y + s * s * link.b.y)
          if (x < -12 || y < -12 || x > screen.width + 12 || y > screen.height + 12) continue
          visible++
          const line = byLink.get(link)
          assert.ok(line && line.from <= s - 0.44 * span && line.to >= s + span)
        }
      }
    }
  }
  assert.ok(visible > 1000)
})
