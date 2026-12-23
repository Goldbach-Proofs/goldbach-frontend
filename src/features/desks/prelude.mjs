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
export const chapters = [0, 0.385, 0.63, 1]
// Chapter markers are destinations only for explicit navigation. The same
// scroll position always gives the same composition, even between chapters.
const cuts = [0.214, 0.533, 0.753]
export const chapterAt = (p) => (p < cuts[0] ? 0 : p < cuts[1] ? 1 : p < cuts[2] ? 2 : 3)

// Dampen wheel increments with a frame-rate independent response. Stop
// within a fraction of a pixel of the actual scroll position.
export function followScroll(position, target, elapsed) {
  const remaining = (position - target) * Math.exp(-elapsed / 56)
  return Math.abs(remaining) < 0.00005 ? target : target + remaining
}

// Text clears the stage briefly while the particles change shape. Fade
// to zero on both sides of each cut so two headings can never overlap.
const fadeIn = [0, 0.296, 0.596, 0.844]
const fadeOut = [0.114, 0.469, 0.688, 1]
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
export function routePreview(tracks) {
  const buckets = representatives.map(() => [])
  const fieldOf = new Map()
  for (const track of tracks) {
    let index = representatives.findIndex(([key, id]) => id === track.id && track.groups[key]?.total > 0)
    if (index < 0) {
      const [name] = Object.keys(track.groups).sort((a, b) => track.groups[b].total - track.groups[a].total)
      index = fields.get(name) ?? 4
    }
    fieldOf.set(track.id, index)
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
      const start = fieldOf.get(track.id),
        end = fieldOf.get(id)
      if (end !== undefined && start !== end) links.push([start, end])
    }
  }
  return { choices, count: tracks.length, links }
}
