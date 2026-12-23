import assert from 'node:assert/strict'
import { test } from 'node:test'
import { logoPages, waveDelay } from '../src/js/marquee.mjs'

test('a rotation includes each organization once, even after a change in column count', () => {
  for (const width of [0, 260, 320, 739, 1060, 1320, 1740]) {
    for (const sponsor of [true, false]) {
      for (const size of [0, 1, 2, 3, 4, 5, 7, 11, 13, 16, 17, 179, 192]) {
        const pages = logoPages(size, width, sponsor)
        assert.ok(pages.length)
        let next = 0
        for (const page of pages) {
          assert.equal(page.start, next)
          assert.equal(page.rows, pages[0].rows)
          if (sponsor) assert.equal(page.rows, 1)
          const count = page.end - page.start
          assert.ok(page.columns > 0 && page.columns <= (sponsor ? 6 : 8))
          assert.ok(count <= page.rows * page.columns)
          assert.ok(!size || (count > 0 && count > (page.rows - 1) * page.columns))
          assert.ok(Math.abs(count - size / pages.length) < 1)
          next = page.end
        }
        assert.equal(next, size)
      }
    }
  }
})

test('hinges turn symmetrically, reversing the wave for back navigation', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    for (let i = 0; i < n; i++) {
      assert.equal(waveDelay(i, n, false), waveDelay(n - i - 1, n, false))
      assert.equal(waveDelay(i + n, n, false), waveDelay(i, n, false) + 56)
      assert.ok(waveDelay(i + n, n, false) < 290)
      assert.ok(waveDelay(i, n, true) >= 0)
    }
    const center = Math.floor(n / 2)
    assert.ok(waveDelay(0, n, false) >= waveDelay(center, n, false))
    assert.ok(waveDelay(0, n, true) <= waveDelay(center, n, true))
  }
})
