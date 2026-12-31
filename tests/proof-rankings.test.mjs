import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '../src/api/http.mjs'
import {
  allTimePage,
  deskPreview,
  rankingOwner,
  searchRankBatch,
  standing,
} from '../src/js/proof-rankings.mjs'

const handle = 'Octo-Cat'
const other = { handle: 'Ada', name: handle, zhihu: { name: handle } }
const mine = { handle: 'octo-cat', points: 22.75 }
const from = { status: 'partial', count: 50, total: 450 }

test('only a bound identity or an explicitly requested matching public record supplies a GitHub handle', () => {
  assert.equal(rankingOwner({ state: 'ready', handle }), handle)
  assert.equal(rankingOwner({ state: 'public', handle }, 'octo-cat'), handle)
  assert.equal(rankingOwner({ state: 'public', handle }), null)
  assert.equal(rankingOwner({ state: 'public', handle }, 'someone-else'), null)
  assert.equal(rankingOwner({ state: 'ready', handle }, handle), null)
  for (const state of ['login', 'link', undefined]) assert.equal(rankingOwner({ state, handle }), null)
  for (const value of ['A B', '@ada', '', 'A'.repeat(40), null, 1]) {
    assert.equal(rankingOwner({ state: 'ready', handle: value }), null)
  }
})

test('the cumulative leaderboard position preserves server order including the cluster and equal scores', () => {
  const desk = {
    rankings: {
      hour: [mine],
      all_time: [{ handle: 'zhu-chen' }, { ...other, points: 22.75 }, mine],
      all_time_total: 42,
      contributors: 4,
    },
  }
  assert.deepEqual(standing(deskPreview(desk), handle), {
    status: 'ranked',
    rank: 3,
    total: 42,
    points: 22.75,
  })
  assert.deepEqual(standing({ items: [other], total: 1 }, handle), { status: 'unranked' })
  assert.deepEqual(standing({ items: [other, { ...mine, points: 0 }], total: 2 }, handle), {
    status: 'ranked',
    rank: 2,
    total: 2,
    points: 0,
  })
})

test('cluster attribution and ambiguous handles cannot be credited to an individual', () => {
  const cluster = { ...mine, zhihu: { profile_url: 'https://www.zhihu.com/people/littlejuruo' } }
  assert.equal(standing({ items: [cluster], total: 1 }, handle).status, 'cluster')
  assert.equal(standing({ items: [{ handle: 'Zhu-Chen' }], total: 1 }, 'zhu-chen').status, 'cluster')
  assert.equal(standing({ items: [mine, { handle }], total: 2 }, handle).status, 'unknown')
})

test('missing, malformed, truncated and hourly rows never imply an absent rank', () => {
  for (const page of [
    null,
    deskPreview({}),
    { items: [mine] },
    { items: [], total: 10 },
    { items: [null], total: 1 },
    { items: [mine], total: 0 },
    { items: [mine], total: 1, mode: 'hour' },
    { items: [mine], total: 4, offset: 2 },
    { items: [other], total: 1, has_more: true },
  ])
    assert.equal(standing(page, handle).status, 'unknown')
  assert.deepEqual(standing({ items: [other], total: 10 }, handle), {
    status: 'partial',
    count: 1,
    total: 10,
  })
  assert.deepEqual(standing({ items: [], total: 0 }, handle), { status: 'unranked' })
})

test('a second page without an offset uses the requested position and rejects mismatched offsets', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ handle: 'guest-' + i }))
  const first = standing({ items: rows, total: 14, has_more: true }, handle)
  const second = { items: [other, mine], total: 14, has_more: false }
  const updates = []
  await searchRankBatch({
    scope: 'site',
    handle,
    from: first,
    signal: new AbortController().signal,
    async read(url) {
      assert.equal(url, '/api/rankings?scope=site&mode=all_time&offset=12&limit=50')
      return second
    },
    update: (result) => updates.push(result),
  })
  assert.deepEqual(updates, [{ status: 'ranked', rank: 14, total: 14, points: 22.75 }])
  for (const offset of [0, 11, '12', null]) {
    assert.equal(standing({ ...second, offset }, handle, first).status, 'unknown')
  }
  // If a contributor moves between reads, a complete traversal still isn't a single snapshot.
  const changed = { items: [other, rows.at(-1)], total: 14, has_more: false }
  assert.equal(standing(changed, handle, first).status, 'not-found')
})

test('one click runs a bounded, serial batch and can resume at the confirmed offset', async () => {
  const updates = []
  const urls = []
  let inFlight = false
  const args = {
    scope: 'site',
    handle,
    from,
    signal: new AbortController().signal,
    update: (result) => updates.push(result),
    async read(url) {
      assert.equal(inFlight, false)
      inFlight = true
      urls.push(url)
      await Promise.resolve()
      const offset = Number(new URL(url, 'https://example.test').searchParams.get('offset'))
      const items = Array.from({ length: 50 }, (_, i) => ({ handle: 'user-' + (offset + i) }))
      if (offset === 200) items[2] = mine
      inFlight = false
      return { total: 450, offset, items }
    },
  }
  assert.equal(allTimePage('desk'), '/api/rankings?mode=all_time&offset=0&limit=50')
  await searchRankBatch(args)
  assert.deepEqual(
    urls,
    [50, 100, 150].map((n) => '/api/rankings?scope=site&mode=all_time&offset=' + n + '&limit=50'),
  )
  assert.deepEqual(
    updates.map(({ count }) => count),
    [100, 150, 200],
  )
  await searchRankBatch({ ...args, from: updates.at(-1) })
  assert.equal(urls.length, 4)
  assert.deepEqual(updates.at(-1), { status: 'ranked', rank: 203, total: 450, points: 22.75 })
})

test('cancel suppresses a late result and prevents another page from starting', async () => {
  const controller = new AbortController()
  let requests = 0
  await searchRankBatch({
    scope: 'desk',
    handle,
    from,
    signal: controller.signal,
    read: async (_, signal) => {
      assert.equal(signal, controller.signal)
      requests++
      controller.abort()
      return { items: [mine], total: 450, offset: 50 }
    },
    update: () => assert.fail('stale search published'),
  })
  assert.equal(requests, 1)
})

test('a changed snapshot, a failed read or a rate limit immediately halts the batch', async () => {
  const input = { scope: 'desk', handle, from, signal: new AbortController().signal }
  for (const offset of [0, 50]) {
    const results = []
    await searchRankBatch({
      ...input,
      read: async () => ({ items: [mine], total: offset === 50 ? 451 : 450, offset }),
      update: (result) => results.push(result),
    })
    assert.deepEqual(results, [{ status: 'unknown' }])
  }
  for (const status of [429, 503]) {
    let requests = 0
    const error = new ApiError(status, null, 'unavailable', '60')
    await assert.rejects(
      searchRankBatch({
        ...input,
        read: async () => {
          requests++
          throw error
        },
        update: () => assert.fail('failed page published'),
      }),
      error,
    )
    assert.equal(requests, 1)
  }
})
