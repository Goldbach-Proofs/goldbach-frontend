export const chapters = [0, 0.28, 0.46, 0.63, 0.8, 1]
// Chapter markers are destinations only for explicit navigation. The same
// scroll position always gives the same composition, even between chapters.
const cuts = [0.18, 0.37, 0.55, 0.72, 0.89]
export const chapterAt = (p) => cuts.filter((cut) => p >= cut).length

// The document supplies the distance. Short screens and reduced motion
// have no sticky track and retain the choice made with the chapter rail.
export function scrollProgress(distance, travel, step) {
  return travel > 1 ? Math.max(0, Math.min(1, distance / travel)) : chapters[step]
}

// Smooth only the artwork. A short response keeps trackpads reversible,
// and the last fraction of a CSS pixel does not keep the renderer awake.
export function followScroll(position, target, elapsed) {
  const remaining = (position - target) * Math.exp(-elapsed / 26)
  return Math.abs(remaining) < 0.00015 ? target : target + remaining
}

// The reading chapters cut directly. Only the opening and map fade.
const fadeIn = [0, 0.26, cuts[1], cuts[2], cuts[3], 0.95]
const fadeOut = [0.1, cuts[1], cuts[2], cuts[3], 0.83, 1]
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

// Ease the copy into and out of the archive cuts, leaving the photographs
// still. No timed animation to finish if the reader stops or reverses.
export function readingOffset(p, i) {
  if (i < 1 || i > 4) return 0
  const entering = i > 1 ? Math.max(0, 1 - (p - cuts[i - 1]) / 0.045) : 0
  const leaving = i < 4 ? Math.max(0, 1 - (cuts[i] - p) / 0.045) : 0
  return 8 * (entering * entering - leaving * leaving)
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
