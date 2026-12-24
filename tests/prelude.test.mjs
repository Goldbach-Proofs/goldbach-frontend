import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fieldPaths, fieldLayout } from '../src/features/desks/prelude-map.mjs'
import { coast } from '../src/features/desks/orbit.mjs'
import {
  pairPage,
  primePairs,
  pairs,
  chapterAt,
  chapters,
  captionAt,
  followScroll,
  routePreview,
  routeOptions,
} from '../src/features/desks/prelude.mjs'

test('the arcs enumerate every unordered prime pair for 100 exactly once', () => {
  function prime(n) {
    if (n < 2) return false
    for (let k = 2; k * k <= n; k++) if (n % k === 0) return false
    return true
  }
  const expected = []
  for (let p = 2; p <= 50; p++) if (prime(p) && prime(100 - p)) expected.push(p)
  assert.deepEqual(pairs, expected)
})

test('each chapter marker lands inside its own scene in either direction', () => {
  assert.deepEqual(chapters.map(chapterAt), [0, 1, 2, 3, 4])
  assert.deepEqual([...chapters].reverse().map(chapterAt), [4, 3, 2, 1, 0])
})

test('the playhead follows the exact scroll target, including reversals between chapters', () => {
  const samples = []
  for (const hz of [30, 60, 120]) {
    let position = 0
    for (let i = 0; i < hz / 10; i++) position = followScroll(position, 0.45, 1000 / hz)
    samples.push(position)
    for (const target of [0.16, 0.26, 0.5, 0.568, 0.72, 0.8, 0.72, 0.5, 0.16]) {
      for (let frame = 0; frame < hz; frame++) {
        const next = followScroll(position, target, 1000 / hz)
        assert.ok(next >= Math.min(target, position) && next <= Math.max(target, position))
        position = next
      }
      assert.equal(position, target)
      assert.equal(followScroll(position, target, 500), target)
    }
  }
  assert.ok(Math.max(...samples) - Math.min(...samples) < 1e-10)
})

test('captions fade continuously in both directions, with complete text at chapter links', () => {
  for (const marker of chapters) {
    assert.equal(captionAt(marker).opacity, 1)
    assert.equal(Math.abs(captionAt(marker).y), 0)
  }
  let before = captionAt(0)
  for (let i = 1; i <= 10000; i++) {
    const current = captionAt(i / 10000)
    assert.ok(current.opacity >= 0 && current.opacity <= 1)
    assert.ok(Math.abs(current.opacity - before.opacity) < 0.003)
    if (current.chapter !== before.chapter) assert.ok(Math.max(current.opacity, before.opacity) < 0.001)
    else assert.ok(Math.abs(current.y - before.y) < 0.06)
    before = current
  }
})

test('representative routes follow published groups and actual cross-field links', () => {
  const track = (id, groups, feeds = []) => ({ id, groups, feeds, counts: { total: 1 } })
  const single = { foundation: { total: 1 } }
  const model = routePreview([
    track('a', single, ['powers', 'b', 'missing']),
    track('powers', single),
    track('b', { correlation: { total: 4 }, grh: { total: 1 } }),
    track('unlisted', { new: { total: 7 } }),
  ])
  assert.deepEqual(
    model.choices.map((row) => row.route?.id),
    ['powers', 'b', undefined, undefined, 'unlisted'],
  )
  assert.deepEqual(model.links, [[0, 1]])
  assert.equal(routePreview([]).count, 0)
})

test('the interactive example counts equal primes once, honors limits and rejects invalid input', () => {
  assert.deepEqual(primePairs(4), [2])
  assert.deepEqual(primePairs(10), [3, 5])
  assert.deepEqual(primePairs(10000).length, 127)
  for (const invalid of [1, 2, 5, 9.9, 10002, NaN, '10']) assert.deepEqual(primePairs(invalid), [])
})

test('prime arc pages spread out endpoints and cover every unordered pair exactly once', () => {
  const all = primePairs(10000)
  const pages = Array.from({ length: Math.ceil(all.length / 6) }, (_, i) => pairPage(all, i))
  assert.ok(pages.every((row) => row.length >= 1 && row.length <= 6))
  assert.deepEqual(
    pages.flat().sort((a, b) => a - b),
    all,
  )
})

test('the orbit coasts the same distance across refresh rates and slows without reversing', () => {
  for (const velocity of [-4, 0, 6]) {
    const [expectedDistance, expectedSpeed] = coast(velocity, 1)
    for (const fps of [30, 60, 120]) {
      let distance = 0,
        speed = velocity
      for (let i = 0; i < fps; i++) {
        const [increment, next] = coast(speed, 1 / fps)
        assert.ok(Math.abs(next) <= Math.abs(speed) && next * speed >= 0)
        distance += increment
        speed = next
      }
      assert.ok(Math.abs(distance - expectedDistance) < 1e-10)
      assert.ok(Math.abs(speed - expectedSpeed) < 1e-10)
    }
  }
})

test('field paths combine repeated feeds without inventing reverse directions', () => {
  assert.deepEqual(fieldPaths([]), [])
  assert.deepEqual(
    fieldPaths([
      [2, 1],
      [1, 2],
      [2, 1],
      [0, 0],
      [4, 3],
      [1, 0],
    ]),
    [
      { a: 1, b: 2, forward: 1, backward: 2 },
      { a: 3, b: 4, forward: 0, backward: 1 },
      { a: 0, b: 1, forward: 0, backward: 1 },
    ],
  )
})

test('route options keep exact counts, group by main field and survive incomplete data', () => {
  const title = (id, track) => track?.title ?? id
  const overview = {
    tracks: [null, { id: 'sieve', title: 'Sieve' }, { id: 'P3-abstract', title: 'P3' }],
    program_counts: {
      'P3-abstract': { total: 4 },
      sieve: { total: 9 },
      foundation: { total: 2 },
      untitled: { total: 1 },
      empty: { total: 0 },
      broken: null,
    },
    route_counts: {
      sieve: { foundation: { total: 1 }, correlation: { total: 8 } },
      'P3-abstract': { correlation: { total: 4 } },
    },
  }
  assert.deepEqual(routeOptions(overview, title), [
    ['foundation', [{ id: 'foundation', total: 2, title: 'foundation' }]],
    [
      'correlation',
      [
        { id: 'sieve', total: 9, title: 'Sieve' },
        { id: 'P3-abstract', total: 4, title: 'P3' },
      ],
    ],
    ['other', [{ id: 'untitled', total: 1, title: 'untitled' }]],
  ])
  assert.deepEqual(routeOptions(undefined, title), [])
})

test('the sky leaves space for the caption and full-map shortcut at each breakpoint', () => {
  for (const [width, height] of [
    [302, 354],
    [360, 600],
    [740, 390],
    [768, 360],
    [1024, 525],
    [1440, 810],
    [2056, 855],
  ]) {
    const mobile = width <= 760
    const fields = fieldLayout(width, height, mobile)
    assert.equal(fields.length, 5)
    for (const field of fields) {
      assert.ok(field.x > field.r && field.x + field.r < width)
      assert.ok(field.y - field.r > height * 0.16)
      assert.ok(field.y + field.r < height * (mobile ? 0.8 : 0.845))
      for (const other of fields)
        if (field !== other) assert.ok(Math.hypot(field.x - other.x, field.y - other.y) > field.r + other.r)
    }
  }
})
