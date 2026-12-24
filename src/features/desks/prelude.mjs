// Each entry is the smaller prime of an unordered pair. This is a finite
// illustration, independent of the project's published verification records.
export const exampleLimit = 10000
export function primePairs(n) {
  if (!Number.isSafeInteger(n) || n < 4 || n > exampleLimit || n % 2 !== 0) return []
  const composite = new Uint8Array(n + 1)
  for (let p = 2; p * p <= n; p++) {
    if (!composite[p]) for (let q = p * p; q <= n; q += p) composite[q] = 1
  }
  const result = []
  for (let p = 2; p <= n / 2; p++) {
    if (!composite[p] && !composite[n - p]) result.push(p)
  }
  return result
}
export const pairs = primePairs(100)

// Deal a sorted list across pages. Showing the first six near-identical
// arcs for a large input would obscure every endpoint except the first.
export function pairPage(all, page) {
  const count = Math.ceil(all.length / 6)
  return all.filter((_, i) => i % count === page)
}
export const chapters = [0, 0.385, 0.6, 0.76, 1]
// Chapter markers are destinations only for explicit navigation. The same
// scroll position always gives the same composition, even between chapters.
const cuts = [0.214, 0.49, 0.685, 0.835]
export const chapterAt = (p) => cuts.filter((cut) => p >= cut).length

// Dampen wheel increments with a frame-rate independent response. Stop
// within a fraction of a pixel of the actual scroll position.
export function followScroll(position, target, elapsed) {
  const remaining = (position - target) * Math.exp(-elapsed / 56)
  return Math.abs(remaining) < 0.00005 ? target : target + remaining
}

// Text clears the stage briefly while the particles change shape. Fade
// to zero on both sides of each cut so two headings can never overlap.
const fadeIn = [0, 0.296, 0.55, 0.738, 0.9]
const fadeOut = [0.114, 0.43, 0.632, 0.782, 1]
export function captionAt(p) {
  const i = chapterAt(p)
  const entering = p < fadeIn[i]
  const k = entering
    ? (fadeIn[i] - p) / (fadeIn[i] - cuts[i - 1])
    : p > fadeOut[i]
      ? (p - fadeOut[i]) / (cuts[i] - fadeOut[i])
      : 0
  const fade = k * k * (3 - 2 * k)
  return { chapter: i, opacity: 1 - fade, y: (entering ? 1 : -1) * 20 * fade }
}

// Same examples as the route guide. Only offer published, navigable routes.
// A route can span several fields. Pick a single home for each point here.
const representatives = [
  ['foundation', 'powers'],
  ['correlation', 'representations'],
  ['exceptions', 'exceptions'],
  ['grh', 'rh-grh-windows'],
  ['other', null],
]
const fields = new Map(representatives.slice(0, 4).map(([key], i) => [key, i]))
// The most common field among a route's lemmas. Anything else is 'other'.
export function fieldOf(groups = {}) {
  const [name] = Object.keys(groups).sort((a, b) => groups[b].total - groups[a].total)
  return fields.has(name) ? name : 'other'
}

// The list endpoint filters by route, not by field. Offer each route under its
// main field, with the exact number of lemmas that choosing it will list.
export function routeOptions(overview, titleOf) {
  const tracks = new Map((overview?.tracks ?? []).filter(Boolean).map((track) => [track.id, track]))
  const groups = new Map(representatives.map(([key]) => [key, []]))
  for (const [id, count] of Object.entries(overview?.program_counts ?? {})) {
    const total = count?.total
    if (!(total > 0)) continue
    const field = fields.has(id) && !tracks.has(id) ? id : fieldOf(overview.route_counts?.[id])
    groups.get(field).push({ id, total, title: titleOf(id, tracks.get(id)) })
  }
  for (const routes of groups.values()) routes.sort((a, b) => b.total - a.total)
  return [...groups].filter(([, routes]) => routes.length)
}

export function routePreview(tracks) {
  const buckets = representatives.map(() => [])
  const homes = new Map()
  for (const track of tracks) {
    let index = representatives.findIndex(([key, id]) => id === track.id && track.groups[key]?.total > 0)
    if (index < 0) {
      index = fields.get(fieldOf(track.groups)) ?? 4
    }
    homes.set(track.id, index)
    buckets[index].push(track)
  }
  const choices = representatives.map(([key, id], i) => ({
    key,
    route:
      buckets[i].find((t) => t.id === id) ??
      buckets[i].slice().sort((a, b) => b.counts.total - a.counts.total)[0],
  }))
  const links = []
  for (const track of tracks) {
    for (const id of track.feeds) {
      const start = homes.get(track.id),
        end = homes.get(id)
      if (end !== undefined && start !== end) links.push([start, end])
    }
  }
  return { choices, count: tracks.length, links }
}
