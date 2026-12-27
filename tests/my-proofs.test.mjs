import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GRADE_KEYS,
  HANDLE_RE,
  PAGE_SIZE,
  filterProofs,
  gradeInfo,
  proofHref,
  sortProofs,
  statsFromPayload,
  statsOf,
  tiers,
} from '../src/js/my-proofs.mjs'

function proof(overrides = {}) {
  return {
    task_id: 'L-1',
    desk: 'goldbach',
    module: 'Goldbach/One.lean',
    file: 'Goldbach/One.lean',
    points: 12,
    points_awarded: 7,
    rarity: 'SSR',
    power: 64,
    plain: { zh: '素数甲', en: 'Prime alpha' },
    brief: { zh: '证明要点甲', en: 'Brief alpha' },
    statement: 'theorem one : True := by trivial',
    route_id: 'route-a',
    role: 'lemma',
    submission: { id: 'sub-1', created_at: 100, finished_at: 120 },
    ...overrides,
  }
}

test('grades map to star levels and keep unrated last', () => {
  assert.deepEqual(GRADE_KEYS, ['EX', 'UR', 'SSR', 'SR', 'R', 'N', 'C'])
  assert.deepEqual(
    GRADE_KEYS.map((grade) => gradeInfo(grade).level),
    [7, 6, 5, 4, 3, 2, 1],
  )
  assert.equal(gradeInfo('SSR').en, tiers.SSR[0])
  assert.equal(gradeInfo('unknown').grade, '')
  assert.equal(gradeInfo('').level, 0)
})

test('filters combine grade, desk and free-text search', () => {
  const items = [
    proof(),
    proof({ task_id: 'L-2', desk: 'bsd', rarity: 'R', plain: { zh: '椭圆曲线', en: 'Elliptic' } }),
    proof({ task_id: 'L-3', desk: 'goldbach', rarity: '', brief: { zh: '模形式', en: '' } }),
  ]
  assert.deepEqual(filterProofs(items).map((item) => item.task_id), ['L-1', 'L-2', 'L-3'])
  assert.deepEqual(filterProofs(items, { grade: 'SSR' }).map((item) => item.task_id), ['L-1'])
  assert.deepEqual(filterProofs(items, { grade: '' }).map((item) => item.task_id), ['L-3'])
  assert.deepEqual(filterProofs(items, { desk: 'bsd' }).map((item) => item.task_id), ['L-2'])
  assert.deepEqual(filterProofs(items, { query: ' 模形式 ' }).map((item) => item.task_id), ['L-3'])
  assert.deepEqual(filterProofs(items, { query: 'ELLIPTIC' }).map((item) => item.task_id), ['L-2'])
  assert.deepEqual(filterProofs(items, { query: 'theorem one' }).map((item) => item.task_id), ['L-1', 'L-2', 'L-3'])
})

test('sorting supports recency, grade, power and title without mutating input', () => {
  const items = [
    proof({ task_id: 'L-old', rarity: 'R', power: 90, submission: { id: 'a', created_at: 10, finished_at: 10 }, plain: { zh: '乙', en: 'Beta' } }),
    proof({ task_id: 'L-new', rarity: 'SSR', power: 10, submission: { id: 'b', created_at: 30, finished_at: 30 }, plain: { zh: '甲', en: 'Alpha' } }),
    proof({ task_id: 'L-mid', rarity: 'SSR', power: 80, submission: { id: 'c', created_at: 20, finished_at: 20 }, plain: { zh: '丙', en: 'Gamma' } }),
  ]
  const before = items.map((item) => item.task_id)
  assert.deepEqual(sortProofs(items, 'recent').map((item) => item.task_id), ['L-new', 'L-mid', 'L-old'])
  assert.deepEqual(sortProofs(items, 'grade').map((item) => item.task_id), ['L-mid', 'L-new', 'L-old'])
  assert.deepEqual(sortProofs(items, 'power').map((item) => item.task_id), ['L-old', 'L-mid', 'L-new'])
  assert.deepEqual(sortProofs(items, 'alpha').map((item) => item.task_id), ['L-new', 'L-old', 'L-mid'])
  assert.deepEqual(items.map((item) => item.task_id), before)
})

test('statistics count accepted proofs, desks, points and highest grade', () => {
  const stats = statsOf([
    proof(),
    proof({ desk: 'bsd', rarity: 'EX', points_awarded: 3 }),
    proof({ desk: 'goldbach', rarity: '', points_awarded: 0 }),
  ])
  assert.equal(stats.accepted, 3)
  assert.equal(stats.desks, 2)
  assert.equal(stats.points, 10)
  assert.equal(stats.highest, 'EX')
  assert.deepEqual(stats.grades, { SSR: 1, EX: 1, '': 1 })
  assert.deepEqual(stats.deskCounts, { goldbach: 2, bsd: 1 })
  assert.equal(statsOf([]).highest, '')
})

test('server pagination payload supplies global stats and defaults to 200 per page', () => {
  assert.equal(PAGE_SIZE, 200)
  const stats = statsFromPayload({
    stats: {
      accepted: 5, desks: 2, points: 15, highest: 'UR',
      grades: { R: 2, UR: 1 }, desk_counts: { goldbach: 3, bsd: 2 },
    },
  }, [proof()])
  assert.deepEqual(stats, {
    accepted: 5, desks: 2, points: 15, highest: 'UR',
    grades: { R: 2, UR: 1 }, deskCounts: { goldbach: 3, bsd: 2 },
  })
  assert.equal(statsFromPayload(null, [proof()]).accepted, 1)
})

test('proof links encode each path segment and handles follow GitHub rules', () => {
  assert.match(proofHref('Goldbach/My File.lean'), /\/blob\/main\/Goldbach\/My%20File\.lean$/)
  assert.equal(proofHref(''), '')
  for (const handle of ['octocat', 'ooseven-zh2013', 'A1-b2']) assert.ok(HANDLE_RE.test(handle), handle)
  for (const handle of ['', '-bad', 'bad-', 'bad--name', 'a_b', 'a'.repeat(40)]) assert.equal(HANDLE_RE.test(handle), false, handle)
})
