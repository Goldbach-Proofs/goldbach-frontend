import assert from 'node:assert/strict'
import test from 'node:test'
import { atlasGraph, atlasLayout, previewTrace, traceAtlas } from '../src/js/atlas-layout.mjs'
import { backgroundPaths } from '../src/js/atlas-links.mjs'

test('reflow indexes preserve edge order, breadth-first depths and first-side ownership of cycles', () => {
  const programs = new Map([
    ['grh', 'GRH'],
    ['foundation', 'Primes'],
  ])
  const rows = Array.from({ length: 2048 }, (_, i) => ({
    id: String(i),
    program: i % 2 ? 'grh' : 'foundation',
    route: String(i % 13),
    parents: i > 1 ? [String(i - 1), String(i - 2), String(i - 1)] : ['external'],
    proved: i % 3 === 0,
  }))
  rows[1023].parents.push('1025', '1023')
  const graph = atlasGraph(rows, programs, new Map())
  const node = graph.nodes[1024]
  const reference = traceAtlas(node, true)
  for (const [width, height] of [
    [390, 700],
    [1400, 560],
  ]) {
    const layout = atlasLayout(graph, width, height)
    const preview = previewTrace(layout, node)
    assert.deepEqual([...preview.before], [...reference.before])
    assert.deepEqual([...preview.after], [...reference.after])
    assert.deepEqual([...preview.nodes], [...reference.nodes])
    const expected = new Map()
    for (const [side, index] of [
      ['before', layout.incoming],
      ['after', layout.outgoing],
    ]) {
      for (const [at, depth] of reference[side]) {
        const links = index.get(at) ?? []
        const adjacent = side === 'before' ? at.input : at.output
        assert.equal(links.length, adjacent.length)
        links.forEach((link, i) => {
          assert.equal(side === 'before' ? link.a : link.b, adjacent[i])
          if (!expected.has(link)) expected.set(link, { link, side, depth })
        })
      }
    }
    assert.deepEqual(preview.paths, [...expected.values()])
    assert.equal(expected.size, layout.links.length)
  }
})

// Exhaustive scoring for a single pair. It gets the full five-link allowance.
function exhaustive(paths, separation) {
  const selected = []
  while (selected.length < 5) {
    const reverse = paths.filter((p) => p.link.a.field !== selected[0]?.link.a.field)
    const candidates = selected.length === 1 && reverse.length ? reverse : paths
    let best
    let score = Infinity
    for (const path of candidates) {
      if (selected.includes(path)) continue
      const { a, b, length } = path.link
      let gap = separation
      for (const { link } of selected) {
        gap = Math.min(gap, Math.hypot(a.x + b.x - link.a.x - link.b.x, a.y + b.y - link.a.y - link.b.y) / 2)
      }
      const cost = length + 2 * (separation - gap)
      if (cost < score) {
        best = path
        score = cost
      }
    }
    selected.push(best)
  }
  return selected
}

test('bridge pruning matches exhaustive scoring for tied, reversed and overlapping links', () => {
  for (const [width, separation] of [
    [719, 16],
    [720, 42],
  ]) {
    for (const reverse of [false, true]) {
      const paths = Array.from({ length: 1200 }, (_, i) => {
        const length = 50 + (i % 17)
        const a = { field: 'grh', x: (i % 5) * separation, y: i % 23 }
        const b = { field: 'foundation', x: a.x + length, y: a.y }
        const link = reverse && i % 7 === 1 ? { a: b, b: a, length } : { a, b, length }
        return { link, i }
      })
      const expected = exhaustive(paths, separation)
      const picked = backgroundPaths(paths, width)
      assert.equal(picked.length, expected.length)
      picked.forEach((path, i) => assert.equal(path, expected[i]))
    }
  }
})
