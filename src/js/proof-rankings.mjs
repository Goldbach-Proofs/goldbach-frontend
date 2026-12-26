import { HANDLE_RE } from './my-proofs.mjs'
import { isProofMeshContributor } from './rankings.mjs'

// /api/rankings supports offsets but no contributor lookup. Only load more
// than the first window on an explicit click, and never walk the whole board.
export const RANK_WINDOW = 50
const SEARCH_PAGES = 3

export function rankingOwner(data, requested = '') {
  if (typeof data?.handle !== 'string' || !HANDLE_RE.test(data.handle)) return null
  if (requested) {
    if (data.state !== 'public' || data.handle.toLowerCase() !== requested.toLowerCase()) return null
  } else if (data.state !== 'ready') return null
  return data.handle
}

export function allTimePage(scope, offset = 0) {
  const params = new URLSearchParams()
  if (scope === 'site') params.set('scope', 'site')
  params.set('mode', 'all_time')
  params.set('offset', String(offset))
  params.set('limit', String(RANK_WINDOW))
  return '/api/rankings?' + params
}

export function deskPreview(desk) {
  const board = desk?.rankings
  const total = board?.totals?.all_time ?? board?.all_time_total ?? board?.contributors
  return { items: board?.all_time, total }
}

export function standing(page, handle, previous) {
  const unknown = { status: 'unknown' }
  if (typeof handle !== 'string' || !HANDLE_RE.test(handle)) return unknown
  if (isProofMeshContributor({ handle })) return { status: 'cluster' }
  const offset = previous?.count ?? 0
  if (
    !Array.isArray(page?.items) ||
    !Number.isSafeInteger(page.total) ||
    page.total < offset + page.items.length ||
    (page.mode != null && page.mode !== 'all_time') ||
    (Object.hasOwn(page, 'offset') && page.offset !== offset) ||
    (previous && previous.total !== page.total)
  )
    return unknown

  const needle = handle.toLowerCase()
  let found = null
  for (const [index, row] of page.items.entries()) {
    if (typeof row?.handle !== 'string' || !HANDLE_RE.test(row.handle)) return unknown
    if (row.handle.toLowerCase() !== needle) continue
    if (found) return unknown
    found = isProofMeshContributor(row)
      ? { status: 'cluster' }
      : {
          status: 'ranked',
          rank: offset + index + 1,
          total: page.total,
          points: Number.isFinite(row.points) ? row.points : null,
        }
  }
  if (found) return found
  const count = offset + page.items.length
  if (!page.items.length && page.total > 0) return unknown
  if (count < page.total) return { status: 'partial', count, total: page.total }
  if (page.has_more) return unknown
  // A live board may reorder between reads even when the total is unchanged.
  return { status: offset > 0 ? 'not-found' : 'unranked' }
}

export async function searchRankBatch({ scope, handle, from, signal, read, update }) {
  let current = from
  for (let i = 0; i < SEARCH_PAGES && current.status === 'partial' && !signal.aborted; i++) {
    const page = await read(allTimePage(scope, current.count), signal)
    if (signal.aborted) return
    current = standing(page, handle, current)
    update(current)
  }
}
