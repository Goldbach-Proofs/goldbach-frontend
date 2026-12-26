export const isBridge = ({ link }) => link.a.field !== link.b.field

// Opposite directions share a budget, but each path keeps its real direction.
function fieldPair({ link: { a, b } }) {
  return a.field < b.field ? a.field + ':' + b.field : b.field + ':' + a.field
}

function sample(paths, limit) {
  if (!limit) return []
  if (paths.length <= limit) return paths
  const step = paths.length / limit
  return Array.from({ length: limit }, (_, i) => paths[Math.floor(i * step)])
}

// Start with a short connection. Prefer the opposite direction next, then
// favour separate midpoints so several links don't look like a single line.
function representatives({ paths, count }, separation) {
  const chosen = []
  while (chosen.length < count) {
    const reverse = chosen.length === 1 && paths.some((path) => path.link.a.field !== chosen[0].link.a.field)
    let best,
      bestScore = Infinity
    for (const path of paths) {
      const { a, b, length } = path.link
      // Separation only adds a non-negative penalty. Equal scores always
      // favour the first path, so longer candidates need no distance checks.
      if (length >= bestScore || (reverse && a.field === chosen[0].link.a.field) || chosen.includes(path))
        continue
      let gap = separation
      for (const { link } of chosen) {
        const dx = a.x + b.x - link.a.x - link.b.x
        const dy = a.y + b.y - link.a.y - link.b.y
        if (Math.abs(dx) >= 2 * gap || Math.abs(dy) >= 2 * gap) continue
        gap = Math.min(gap, Math.hypot(dx, dy) / 2)
      }
      const score = length + 2 * (separation - gap)
      if (score >= bestScore) continue
      best = path
      bestScore = score
    }
    chosen.push(best)
  }
  return chosen
}

export function backgroundPaths(paths, width) {
  const narrow = width < 720
  const local = []
  const pairs = new Map()
  const groups = []
  for (const path of paths) {
    if (!isBridge(path)) {
      local.push(path)
      continue
    }
    // Index by the existing field names instead of allocating a pair string
    // for every edge. Keep first-seen order for groups with equal weight.
    const { a, b } = path.link
    const first = a.field < b.field ? a.field : b.field
    const second = a.field < b.field ? b.field : a.field
    let neighbors = pairs.get(first)
    if (!neighbors) {
      neighbors = new Map()
      pairs.set(first, neighbors)
    }
    let pair = neighbors.get(second)
    if (!pair) {
      pair = { paths: [], count: 1 }
      neighbors.set(second, pair)
      groups.push(pair)
    }
    pair.paths.push(path)
  }

  // Reserve one real dependency per visible pair. Distribute the remaining
  // slots by square-root weight so the largest field can't dominate the map.
  groups.sort((a, b) => b.paths.length - a.paths.length)
  const budget = narrow ? 18 : 30
  for (let i = groups.length; i < budget; i++) {
    let next,
      highest = 0
    for (const group of groups) {
      if (group.count >= Math.min(5, group.paths.length)) continue
      const priority = Math.sqrt(group.paths.length) / (group.count + 0.5)
      if (priority > highest) {
        next = group
        highest = priority
      }
    }
    if (!next) break
    next.count++
  }
  const localLimit = narrow ? 16 : 42
  const separation = narrow ? 16 : 42
  return [...sample(local, localLimit), ...groups.flatMap((group) => representatives(group, separation))]
}

export function flowPaths(paths, scale, width, highlight) {
  const narrow = width < 720
  // Neighbouring fields can be less than 50px apart on phones.
  const eligible = paths.filter((path) => {
    const minimum = highlight || (narrow && isBridge(path)) ? 28 : 50
    return path.link.length * scale > minimum
  })
  if (highlight) return sample(eligible, narrow ? 8 : 16)

  // The background arrives in descending order of pair strength. Light one
  // path per pair first, then spare bridges, then local dependencies.
  const limit = narrow ? 5 : 10
  const seen = new Set()
  const first = [],
    extra = [],
    local = []
  for (const path of eligible) {
    if (!isBridge(path)) local.push(path)
    else {
      const key = fieldPair(path)
      if (seen.has(key)) extra.push(path)
      else first.push(path)
      seen.add(key)
    }
  }
  const lights = [...first, ...extra].slice(0, limit)
  return [...lights, ...sample(local, limit - lights.length)]
}
