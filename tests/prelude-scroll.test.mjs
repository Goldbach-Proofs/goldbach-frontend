import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  chapterAt,
  chapters,
  followScroll,
  readingOffset,
  scrollProgress,
} from '../src/features/desks/prelude.mjs'

test('native scroll uses the actual track, without magnetizing a nearby chapter', () => {
  for (const travel of [760, 1120, 1305.5]) {
    assert.equal(scrollProgress(-50, travel, 4), 0)
    assert.equal(scrollProgress(travel + 50, travel, 1), 1)
    for (const distance of [3, 37.5, travel * 0.31, travel * 0.32, travel * 0.31, 37.5]) {
      assert.equal(scrollProgress(distance, travel, 0), distance / travel)
    }
  }
})

test('short screens and reduced motion keep the manually chosen scene during page scroll', () => {
  for (const travel of [-1, 0, 0.5, 1]) {
    chapters.forEach((marker, index) => {
      for (const distance of [-200, 0, 3000]) assert.equal(scrollProgress(distance, travel, index), marker)
    })
  }
})

test('copy eases in and out around archive cuts while each reading position remains stable', () => {
  const offset = (p) => readingOffset(p, chapterAt(p))
  for (const p of chapters) assert.equal(offset(p), 0)
  for (const cut of [0.37, 0.55, 0.72]) {
    assert.ok(offset(cut - 0.01) < offset(cut - 0.02))
    assert.ok(offset(cut + 0.01) > offset(cut + 0.02))
    assert.ok(Math.abs(offset(cut + 0.01) + offset(cut - 0.01)) < 1e-10)
  }
  for (let i = 0; i <= 1000; i++) assert.ok(Math.abs(offset(i / 1000)) <= 8)
})

test('a wheel increment settles within 200 ms at common display rates', () => {
  for (const hz of [30, 60, 90, 120]) {
    let position = 0
    for (const target of [0.08, 0.17, 0.13, 0.04, 0]) {
      for (let i = 0; i < hz / 5; i++) position = followScroll(position, target, 1000 / hz)
      assert.equal(position, target)
    }
  }
})
