import assert from 'node:assert/strict'
import test from 'node:test'
import { partition } from './browser/partition.mjs'

test('browser partitions register every case exactly once, including an uneven tail', () => {
  for (const count of [1, 2, 4, 6]) {
    const cases = Array.from({ length: 141 }, (_, i) => i)
    const seen = []
    for (let i = 0; i < count; i++) {
      const add = partition((id) => seen.push(id), `${i}/${count}`)
      for (const id of cases) add(id)
    }
    assert.deepEqual(
      seen.sort((a, b) => a - b),
      cases,
    )
  }
})

test('invalid browser shard settings cannot pass with an empty run', () => {
  for (const spec of ['', '0/0', '-1/3', '3/3', '0/1/2', '1.5/4', 'foo']) {
    assert.throws(() => partition(() => {}, spec), /Invalid/)
  }
})
