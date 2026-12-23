import assert from 'node:assert/strict'
import { test } from 'node:test'
import { logoPages } from '../src/js/marquee.mjs'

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
