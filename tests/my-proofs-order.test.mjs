import assert from 'node:assert/strict'
import test from 'node:test'
import { filterProofs, PAGE_SIZE, sortProofs } from '../src/js/my-proofs.mjs'

test('reusing sorted proofs preserves filter results, ties and page boundaries', () => {
  const items = Object.freeze(
    Array.from({ length: PAGE_SIZE * 5 }, (_, i) => ({
      task_id: 'L-' + i,
      desk: i % 2 ? 'goldbach' : 'bsd',
      rarity: ['', 'R', 'SSR'][i % 3],
      plain: { zh: i % 2 ? '素数' : '椭圆曲线', en: i % 2 ? 'Prime' : 'Curve' },
      statement: i % 5 ? 'theorem proof : True := by trivial' : '',
      power: i % 4,
      submission: { finished_at: 100 + (i % 4), legacy: i % 3 === 0 },
    })),
  )
  for (const sort of ['recent', 'alpha', 'grade', 'power']) {
    const ordered = sortProofs(items, sort)
    for (const grade of ['all', 'SSR', '']) {
      for (const desk of ['all', 'goldbach', 'bsd']) {
        for (const query of ['', '  ', '椭圆曲线', 'PRIME', ' THEOREM ', 'L-3', 'missing']) {
          const needle = query.trim().toLowerCase()
          const expected = sortProofs(filterProofs(items, { grade, desk, query }), sort)
          const actual = filterProofs(ordered, { grade, desk, query: needle })
          assert.equal(actual.length, expected.length)
          for (let start = 0; start < expected.length; start += PAGE_SIZE) {
            assert.deepEqual(
              actual.slice(start, start + PAGE_SIZE),
              expected.slice(start, start + PAGE_SIZE),
              JSON.stringify({ sort, grade, desk, query, start }),
            )
          }
        }
      }
    }
  }
})
