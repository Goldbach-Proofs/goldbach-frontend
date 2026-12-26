import { select, zoom, zoomIdentity, easeCubicInOut } from 'd3'
import { cameraAt, constrainCamera, maxZoom, restoreCamera, saveCamera, zoomCamera } from './atlas-camera.mjs'
import { tr } from './config.mjs'
import { approach, pacer } from './frames.mjs'
import { MAP_FLOW_SPEED } from './motion.mjs'
import { findAtlasNode, previewTrace, routeAt, routeLabels, sectorRim, sectorTally } from './atlas-layout.mjs'
import { backgroundPaths, flowPaths, isBridge } from './atlas-links.mjs'

const tau = 2 * Math.PI

// Read the CSS palette only when mounting or switching themes. The canvas
// keeps its own raster caches, so a CSS change alone cannot recolour a frame.
function atlasPalette(canvas, dark) {
  const style = getComputedStyle(canvas)
  const color = (name) => style.getPropertyValue(name).trim()
  return {
    dark,
    proved: color('--map-proved'),
    rest: color('--map-rest'),
    external: color('--map-external'),
    upstream: color('--upstream'),
    downstream: color('--downstream'),
    ink: color('--map-label-ink'),
    paper: color('--map-paper'),
    focus: color('--map-focus'),
    glow: color('--map-halo'),
    wash: color('--map-wash'),
    edge: color('--map-edge'),
    sector: color('--map-sector'),
    route: color('--map-route'),
    isolatedSize: dark ? 0.88 : 1,
    isolatedOpacity: dark ? 0.7 : 0.9,
    stream: {
      proved: color('--map-stream-proved'),
      rest: color('--map-stream-rest'),
      upstream: color('--map-stream-upstream'),
      downstream: color('--map-stream-downstream'),
    },
  }
}

const short = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s)

function halo(ctx, x, y, r, color, opacity) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color)
  g.addColorStop(1, color + '00')
  ctx.fillStyle = g
  ctx.globalAlpha = opacity
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}

function curve(ctx, link) {
  ctx.moveTo(link.a.x, link.a.y)
  ctx.quadraticCurveTo(link.x, link.y, link.b.x, link.b.y)
}

function paintLabels(ctx, layout, camera, focus, matches, colors, badges) {
  const { k, x, y } = camera
  if (k < 7 && !focus) return
  const bounds = focus ? layout.room : layout
  const taken = badges.map(({ style }) => ({ x: style.left, y: style.top, w: style.maxWidth / 2 }))
  ctx.save()
  ctx.setTransform(ctx.canvas.width / layout.width, 0, 0, ctx.canvas.height / layout.height, 0, 0)
  ctx.font = '550 13px system-ui, sans-serif'
  ctx.lineJoin = 'round'
  ctx.textAlign = 'center'
  ctx.lineWidth = 5
  ctx.strokeStyle = colors.paper
  ctx.globalAlpha = 0.97
  function label(node) {
    const px = node.x * k + x,
      py = node.y * k + y - 12
    if (px < 0 || py < 15 || px > bounds.width || py > bounds.height - 5) return
    const title = branchName(node)
    if (!title) return
    const t = short(title, /[\u4e00-\u9fff]/.test(title) ? 15 : 26)
    const w = ctx.measureText(t).width / 2 + 8
    if (!focus) {
      const route = routeAt(layout, node.x, node.y)
      if (route?.items.length > 1) {
        const dx = Math.abs(px - camera.applyX(route.cx)) + w
        const dy = Math.abs(py - camera.applyY(route.cy) - 4) + 10
        if (Math.hypot(dx, dy) > route.radius * k) return
      }
    }
    if (
      px - w < 0 ||
      px + w > bounds.width ||
      taken.some((r) => Math.abs(r.x - px) < r.w + w && Math.abs(r.y - py) < 30)
    )
      return
    ctx.strokeText(t, px, py)
    ctx.fillText(t, px, py)
    taken.push({ x: px, y: py, w })
  }
  const nodes = focus ? focus.nodes : matches || layout.graph.nodes
  for (const n of nodes) {
    if (taken.length >= badges.length + Math.max(4, Math.round(layout.width / 90))) break
    if (focus && focus.nodes.size > 36 && n !== focus.node && k < 2) continue
    if (!focus && n.spacing * k < 14) continue
    ctx.fillStyle = focus?.node === n ? colors.rest : colors.ink
    label(n)
  }
  ctx.restore()
}

// The conjecture is the only four-pointed star. Its core stays visible
// on the static layer when motion is paused, reduced or off screen.
function star(ctx, { x, y }, reach, color, opacity) {
  ctx.fillStyle = color
  ctx.globalAlpha = opacity
  ctx.beginPath()
  ctx.moveTo(x, y - reach)
  ctx.quadraticCurveTo(x, y, x + reach, y)
  ctx.quadraticCurveTo(x, y, x, y + reach)
  ctx.quadraticCurveTo(x, y, x - reach, y)
  ctx.quadraticCurveTo(x, y, x, y - reach)
  ctx.fill()
}

// Render the static field instruments once per view, never on the animation layer.
function background(ctx, sector, k, colors, view) {
  const { x, y, radius, field } = sector
  if (radius <= 0) return
  const { fraction } = sectorTally(sector, view.linkedOnly)
  const color = field === 'external' ? colors.external : colors.sector
  const lit = view.highlight === field
  const muted = view.focus || (view.highlight && !lit) || view.searching
  const strength = muted ? 0.17 : lit ? 1 : 0.64
  const rim = sectorRim(radius, k)
  ctx.save()
  ctx.translate(x, y)
  halo(ctx, 0, 0, radius * 1.44, color, strength * (lit ? 0.19 : 0.11))
  ctx.lineWidth = 1 / k
  ctx.strokeStyle = color
  ctx.globalAlpha = strength * 0.42
  if (fraction == null) ctx.setLineDash([3 / k, 5 / k])
  ctx.beginPath()
  ctx.arc(0, 0, rim, 0, tau)
  ctx.stroke()
  if (fraction != null) {
    const start = -tau / 4
    const end = start + tau * fraction
    if (radius * k > 59) {
      const ticks = radius * k > 160 ? 100 : 50
      ctx.globalAlpha = strength * 0.54
      ctx.beginPath()
      for (let i = 0; i < ticks; i++) {
        const theta = start + (i * tau) / ticks
        const dx = Math.cos(theta),
          dy = Math.sin(theta)
        const size = i % 5 ? 2.3 : 5.5
        ctx.moveTo(dx * (rim + 2.5 / k), dy * (rim + 2.5 / k))
        ctx.lineTo(dx * (rim + (size + 2.5) / k), dy * (rim + (size + 2.5) / k))
      }
      ctx.stroke()
    }
    if (fraction > 0) {
      ctx.globalAlpha = strength * 0.84
      ctx.lineCap = 'round'
      ctx.lineWidth = (lit ? 2.4 : 1.4) / k
      ctx.strokeStyle = colors.proved
      ctx.beginPath()
      ctx.arc(0, 0, rim, start, end)
      ctx.stroke()
      ctx.translate(Math.cos(end) * rim, Math.sin(end) * rim)
      glow(ctx, 0, 0, (lit ? 13 : 8) / k, colors.proved, strength * 0.7)
      ctx.fillStyle = colors.proved
      ctx.globalAlpha = strength
      ctx.beginPath()
      ctx.arc(0, 0, (lit ? 3.25 : 2.25) / k, 0, tau)
      ctx.fill()
    }
  }
  ctx.restore()
}

// Reserve the feathered edge for an individual route being inspected.
function routeEdge(ctx, { cx, cy, radius }, scale) {
  const feather = Math.min(radius * 0.32, 5 / scale)
  return ctx.createRadialGradient(cx, cy, radius - feather, cx, cy, radius + feather * 0.4)
}

function highlightRoute(ctx, route, scale, colors, opacity = 1) {
  const { cx, cy, radius } = route
  const edge = colors.sector
  const surface = routeEdge(ctx, route, scale)
  surface.addColorStop(0, edge + '00')
  surface.addColorStop(0.42, edge + '19')
  surface.addColorStop(0.68, edge + (colors.dark ? '99' : '73'))
  surface.addColorStop(1, edge + '00')
  ctx.fillStyle = surface
  ctx.globalAlpha = opacity
  const r = radius + 2 / scale
  ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r)
}

// The graph and its highlights are static. Only the gradient overlay moves.
// `plain` is the finished picture of the same map with nothing selected.
function paint(ctx, layout, camera, view, colors, previewScale = 0, plain = null) {
  const { width, height, links, graph } = layout
  const { k, x, y } = camera
  const { focus, matches, edges, highlight } = view
  const active = focus?.nodes || matches
  const faint = plain && (active || highlight)
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  if (faint) {
    ctx.globalAlpha = 0.09
    ctx.drawImage(plain, 0, 0, width, height)
  }
  ctx.translate(x, y)
  ctx.scale(k, k)
  const inView = (n) =>
    n.x * k + x >= -24 && n.x * k + x <= width + 24 && n.y * k + y >= -24 && n.y * k + y <= height + 24
  // Size the cached drag preview for the destination scale.
  const scale = previewScale || k
  const emphasis = []
  let flowing = []
  if (scale < 3) for (const sector of layout.sectors) background(ctx, sector, scale, colors, view)
  for (const route of layout.routes) {
    const { cx, cy, radius, field, items } = route
    if (items.length < 6 || !inView({ x: cx, y: cy })) continue
    const dim = active || scale > 5 || (highlight && field !== highlight)
    halo(ctx, cx, cy, radius * 1.54, colors.route, dim ? 0.021 : colors.dark ? 0.084 : 0.108)
  }
  if (focus) {
    const route = routeAt(layout, focus.node.x, focus.node.y)
    if (route?.items.length > 1) highlightRoute(ctx, route, scale, colors)
  }
  if (edges) {
    for (const l of links) {
      if (focus) {
        const direct = l.a === focus.node || l.b === focus.node
        if (direct || (view.deep && focus.nodes.has(l.a) && focus.nodes.has(l.b))) {
          const tone = focus.before.has(l.a) && l.a !== focus.node ? 'upstream' : 'downstream'
          emphasis.push({ link: l, tone, direct })
        }
      } else {
        // Avoid a web of unrelated lines crossing an enlarged viewport.
        // Hover and pinned paths still extend to off-screen neighbours.
        if (!inView(l.a) || !inView(l.b)) continue
        if (matches && (!matches.has(l.a) || !matches.has(l.b))) continue
        if (highlight && (l.a.field !== highlight || l.b.field !== highlight)) continue
        flowing.push({ link: l, tone: l.a.state === 'rest' ? 'rest' : 'proved' })
      }
    }
    if (flowing.length) {
      flowing = backgroundPaths(flowing, width)
      ctx.strokeStyle = colors.edge
      // Batch each layer so overlapping paths don't pile up into dark knots.
      const bridgeAlpha = width < 720 ? 0.22 : 0.32
      const localAlpha = flowing.length > 40 ? 0.14 : 0.31
      for (const cross of [false, true]) {
        ctx.lineWidth = (cross ? 0.85 : 0.9) / k
        ctx.globalAlpha = cross ? bridgeAlpha : localAlpha
        ctx.beginPath()
        for (const path of flowing) if (isBridge(path) === cross) curve(ctx, path.link)
        ctx.stroke()
      }
    }
    if (emphasis.length) traceLinks(ctx, emphasis, k, colors, false)
  }
  let starRadius = 0
  const sizeScale = scale ** 0.78
  for (const n of graph.nodes) {
    if (!inView(n) || (view.linkedOnly && !n.linked)) continue
    const on = (!active || active.has(n)) && (!highlight || n.field === highlight)
    if (!on && faint) continue
    const color = colors[n.state]
    const isolated = !active && !n.linked && scale < 2
    const r = Math.min(5.8, n.size * sizeScale * (isolated ? colors.isolatedSize : 1)) / scale
    let radius = active && on && active.size < 160 ? Math.max(r, (focus ? 2.7 : 2.25) / scale) : r
    const goal = n === graph.goal && on
    if (goal) {
      radius = Math.min(5.8, 3.2 * scale ** 0.4) / scale
      starRadius = radius
      halo(ctx, n.x, n.y, radius * 6, colors.glow, 0.48)
    } else if (
      on &&
      ((n.input.length + n.output.length >= 6 && scale < 8) ||
        (focus && focus.nodes.size < 160) ||
        (matches && matches.size <= 100))
    ) {
      halo(ctx, n.x, n.y, radius * 5, color, focus ? 0.45 : 0.25)
    }
    ctx.fillStyle = color
    const opacity = isolated ? colors.isolatedOpacity : n.proved ? 0.93 : 1
    ctx.globalAlpha = on ? opacity : 0.085
    ctx.beginPath()
    ctx.arc(n.x, n.y, radius, 0, tau)
    ctx.fill()
    if (goal) {
      star(ctx, n, radius * 2.7, colors.rest, 1)
      star(ctx, n, radius * 0.95, colors.dark ? '#fffdf1' : '#ffdd83', 1)
    } else if (on && ((focus && focus.nodes.size < 48) || scale > 4)) {
      ctx.globalAlpha = 0.65
      ctx.strokeStyle = color
      ctx.lineWidth = 0.75 / scale
      ctx.beginPath()
      ctx.arc(n.x, n.y, radius + 2 / scale, 0, tau)
      ctx.stroke()
    }
  }
  if (focus) {
    paintOrigin(ctx, focus.node, scale, colors)
    ctx.strokeStyle = colors.focus
    ctx.lineWidth = 1.5 / scale
    ctx.globalAlpha = 1
    ctx.beginPath()
    ctx.arc(focus.node.x, focus.node.y, 12 / scale, 0, tau)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  const badges = !previewScale && routeLabels(layout, camera, view)
  if (!previewScale) paintLabels(ctx, layout, camera, focus, matches, colors, badges)
  ctx.restore()
  if (previewScale) return
  // Original propositions and cuts are clickable but never part of the
  // dependency traversal. Only add them to the hit targets for this frame.
  let targets = active
  if (focus) {
    const { node } = focus
    if (node.origin) targets = new Set([...targets, node.origin])
    else if (!node.linked && node.cuts?.length) targets = new Set([...targets, ...node.cuts])
  }
  // Keep pinned dependencies on the static layer, independent of the goal star.
  return { targets, badges, starRadius, lights: focus ? [] : flowPaths(flowing, k, width, false) }
}

// Shade the map around the route being inspected, and mark its edge.
function paintLens(ctx, { width, height }, { x, y, r, ring, shade }, colors) {
  ctx.clearRect(0, 0, width, height)
  const route = { cx: x, cy: y, radius: r }
  if (shade > 0) {
    ctx.globalAlpha = shade
    ctx.fillStyle = colors.wash
    if (ring > 0) {
      const edge = routeEdge(ctx, route, 1)
      const inside = Math.round(255 * (1 - ring / 2))
      edge.addColorStop(0, colors.wash + inside.toString(16).padStart(2, '0'))
      edge.addColorStop(1, colors.wash)
      ctx.fillStyle = edge
    }
    ctx.fillRect(0, 0, width, height)
  }
  if (ring > 0) highlightRoute(ctx, route, 1, colors, ring)
}

// Prefer the side covering the fewest neighbours. Never cover the pointer.
// An open panel stays on its side for as long as that is possible.
function choosePanel({ width, height }, camera, trace, open) {
  const margin = Math.min(width * 0.46, 352) + 40
  const centre = camera.applyX(trace.node.x)
  if (centre < margin || centre > width - margin) return centre < width / 2 ? 'right' : 'left'
  if (open) return open
  let balance = 0
  for (const n of trace.nodes) {
    const [x, y] = camera.apply([n.x, n.y])
    if (x < 0 || x > width || y < 0 || y > height) continue
    const weight = trace.before.get(n) === 1 || trace.after.get(n) === 1 ? 6 : 1
    if (x < margin) balance += weight
    if (x > width - margin) balance -= weight
  }
  return balance === 0 ? (centre < width / 2 ? 'right' : 'left') : balance > 0 ? 'right' : 'left'
}

function branchName(n) {
  return n.route === '__goal'
    ? n.routeTitle
    : (n.text || n.id).replace(/^【[^】]+】|^\[Difficulty:[^\]]+\]|^新路线\s*·[^·]*·\s*/, '').trim()
}

// Label a few direct neighbours on the map. Leader lines start at the real
// points, even when several lemmas are only a few pixels apart.
function labelBranches(ctx, layout, camera, focus, colors) {
  const { width, height } = layout
  if (width < 720) return []
  const { node } = focus
  const [cx, cy] = camera.apply([node.x, node.y])
  const panel = Math.min(width * 0.46, 352) + 34
  const left = focus.panel === 'right' ? 18 : panel
  const right = focus.panel === 'right' ? width - panel : width - 18
  const occupied = [{ x: cx - 34, y: cy, w: 68 }]
  const max = width < 925 ? 2 : 5
  const peers = [...node.input, ...node.output]
  const anchors = peers.map((n) => camera.apply([n.x, n.y]))
  ctx.save()
  ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0)
  ctx.font = '550 13px system-ui,sans-serif'
  ctx.lineWidth = 1
  ctx.textBaseline = 'middle'
  function place(n, color, tag, sign) {
    if (!n || occupied.length > max) return
    const [px, py] = camera.apply([n.x, n.y])
    if (px < left - 12 || px > right + 12 || py < 0 || py > height) return
    const name = branchName(n)
    const title = short(name, /[\u4e00-\u9fff]/.test(name) ? 16 : 26)
    const tagWidth = ctx.measureText(tag).width + 18
    const w = tagWidth + ctx.measureText(title).width + 20
    const side = Math.abs(px - cx) < 48 ? sign : Math.sign(px - cx)
    const above = py < cy ? -1 : 1
    for (const [dx, dy] of [
      [side, above],
      [side, -above],
      [-side, above],
      [-side, -above],
      [side, 2 * above],
      [side, -2 * above],
      [-side, 2 * above],
      [-side, -2 * above],
    ]) {
      const end = px + dx * (Math.abs(dy) * 26 + 12),
        y = py + dy * 48
      const x = dx > 0 ? end : end - w
      if (x < left || x + w > right || y < 24 || y > height - 24) continue
      if (occupied.some((r) => x < r.x + r.w + 8 && x + w + 8 > r.x && Math.abs(y - r.y) < 41)) continue
      if (anchors.some(([u, v]) => u > x - 8 && u < x + w + 8 && Math.abs(y - v) < 23)) continue
      occupied.push({ x, y, w })
      ctx.strokeStyle = color
      ctx.globalAlpha = 0.68
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(end - dx * 11, y)
      ctx.lineTo(end, y)
      ctx.stroke()
      ctx.globalAlpha = 0.96
      ctx.fillStyle = colors.paper
      ctx.beginPath()
      ctx.roundRect(x, y - 15, w, 30, 6)
      ctx.fill()
      ctx.globalAlpha = 0.44
      ctx.stroke()
      ctx.globalAlpha = 1
      ctx.fillStyle = color
      ctx.fillText(tag, x + 10, y)
      ctx.fillStyle = colors.ink
      ctx.fillText(title, x + tagWidth + 4, y)
      return
    }
  }
  if (node.origin) place(node.origin, colors.external, tr('原命题', 'Origin'), -1)
  for (let i = 0; i < Math.min(max, Math.max(node.input.length, node.output.length)); i++) {
    place(node.input[i], colors.upstream, tr('前提', 'Input'), -1)
    place(node.output[i], colors.downstream, tr('引用', 'Uses'), 1)
  }
  ctx.restore()
  return occupied.slice(1)
}

function arrowAt(ctx, link, t, k, size) {
  const { a, b, x, y } = link
  const u = 1 - t
  ctx.save()
  ctx.translate(u * u * a.x + 2 * u * t * x + t * t * b.x, u * u * a.y + 2 * u * t * y + t * t * b.y)
  ctx.rotate(Math.atan2(u * (y - a.y) + t * (b.y - y), u * (x - a.x) + t * (b.x - x)))
  ctx.scale(size / k, size / k)
  ctx.beginPath()
  ctx.moveTo(1, 0)
  ctx.lineTo(-0.76, -0.76)
  ctx.lineTo(-0.42, 0)
  ctx.lineTo(-0.76, 0.76)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

// Stroke each direction and depth in one pass so coincident dependencies
// don't accumulate into a solid wedge at a heavily cited lemma.
function traceLinks(ctx, paths, k, colors, hover) {
  const busy = paths.length > 44
  for (const direct of [false, true]) {
    for (const tone of ['upstream', 'downstream']) {
      const group = paths.filter((p) => p.direct === direct && p.tone === tone)
      if (!group.length) continue
      ctx.strokeStyle = colors[tone]
      ctx.fillStyle = colors[tone]
      ctx.beginPath()
      for (const { link } of group) curve(ctx, link)
      if (direct && hover && !busy) {
        ctx.lineWidth = 7 / k
        ctx.globalAlpha = 0.1
        ctx.stroke()
      }
      ctx.lineWidth = (direct && !busy ? (hover ? 2 : 1.6) : 1) / k
      ctx.globalAlpha = direct ? (busy ? 0.62 : 0.86) : busy ? 0.16 : 0.46
      ctx.stroke()
      if (group.length > 16 || (!direct && (busy || !hover))) continue
      for (const { link } of group) {
        const length = link.length * k
        if (length > 34) arrowAt(ctx, link, hover ? 0.62 : 1 - 10 / length, k, direct ? 5 : 4)
      }
    }
  }
}

function sourceLine(ctx, from, to, k, color) {
  ctx.save()
  ctx.setLineDash([5 / k, 5 / k])
  ctx.strokeStyle = color
  ctx.lineWidth = 1.6 / k
  ctx.globalAlpha = 0.95
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x, to.y)
  ctx.stroke()
  ctx.restore()
}

function paintOrigin(ctx, node, k, colors) {
  const origin = node.origin
  if (origin) {
    sourceLine(ctx, node, origin, k, colors.external)
    mark(ctx, origin, k, colors.external, 5, colors.paper)
  } else if (!node.linked && node.cuts?.length) {
    for (const cut of node.cuts) {
      sourceLine(ctx, cut, node, k, colors.external)
      mark(ctx, cut, k, colors.external, 3)
    }
  }
}

function mark(ctx, n, k, color, r, outline, opacity = 1) {
  if (outline) halo(ctx, n.x, n.y, (r + 12) / k, color, 0.46)
  ctx.globalAlpha = opacity
  ctx.beginPath()
  ctx.arc(n.x, n.y, r / k, 0, tau)
  ctx.fillStyle = color
  ctx.fill()
  if (outline) {
    ctx.strokeStyle = outline
    ctx.lineWidth = 1.5 / k
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(n.x, n.y, (r + 1.5) / k, 0, tau)
    ctx.lineWidth = 1 / k
    ctx.strokeStyle = color
    ctx.stroke()
  }
}

// Cache the preview once per hover, even for very long proof chains.
function paintPreview(ctx, layout, camera, focus, colors) {
  const { k, x, y } = camera
  const { node, paths, before, after } = focus
  const busy = paths.length > 44
  ctx.clearRect(0, 0, layout.width, layout.height)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(k, k)
  paintOrigin(ctx, node, k, colors)
  traceLinks(ctx, paths, k, colors, true)
  for (const [depths, color] of [
    [before, colors.upstream],
    [after, colors.downstream],
  ]) {
    for (const [n, depth] of depths) {
      if (!depth) continue
      mark(
        ctx,
        n,
        k,
        color,
        depth === 1 ? (busy ? 3.2 : 4.6) : busy ? 1.85 : 3.1,
        depth === 1 && !busy ? colors.paper : null,
        busy && depth > 1 ? 0.4 : 1,
      )
    }
  }
  halo(ctx, node.x, node.y, 30 / k, colors.glow, 0.44)
  mark(ctx, node, k, colors.focus, 5)
  ctx.restore()
  return labelBranches(ctx, layout, camera, focus, colors)
}

// Reuse one soft brush per tint across the whole catalogue.
const glows = new Map()
function glow(ctx, x, y, radius, color, alpha) {
  if (!glows.has(color)) {
    const tile = document.createElement('canvas')
    tile.width = tile.height = 40
    halo(tile.getContext('2d'), 20, 20, 20, color, 1)
    glows.set(color, tile)
  }
  ctx.globalAlpha = alpha
  ctx.drawImage(glows.get(color), x - radius, y - radius, radius * 2, radius * 2)
}

const fadeEnd = 0.72

// Prepare only the sampled streams, once per stationary view. A quadratic
// stays inside the hull of its endpoints and control point. Allow for the
// largest glow (12 CSS pixels), the stroke and antialiasing at the edges.
export function motionPaths(paths, { width, height }, { k, x, y }, highlight) {
  const pad = 16
  const left = (-pad - x) / k,
    right = (width + pad - x) / k
  const top = (-pad - y) / k,
    bottom = (height + pad - y) / k
  const visible = []
  for (let i = 0; i < paths.length; i++) {
    const { link, tone } = paths[i]
    const { a, b, length } = link
    if (
      Math.max(a.x, b.x, link.x) < left ||
      Math.min(a.x, b.x, link.x) > right ||
      Math.max(a.y, b.y, link.y) < top ||
      Math.min(a.y, b.y, link.y) > bottom
    )
      continue
    const dx = b.x - a.x,
      dy = b.y - a.y
    const pixels = length * k
    const span = Math.min(0.43, (highlight ? 145 : 120) / pixels)
    const period = ((highlight ? 2600 : 4000) + pixels * 4) / MAP_FLOW_SPEED
    // The bend is perpendicular to the chord. Project the viewport onto
    // that axis to bound the visible parameter interval, even on bends.
    const center = ((width / 2 - x - k * a.x) * dx + (height / 2 - y - k * a.y) * dy) / length
    const half = (width * Math.abs(dx) + height * Math.abs(dy)) / (2 * length)
    // The band starts at t - span and fades fully at t + (2 * fadeEnd - 1) * span.
    const from = (Math.max(0, center - half) - pad) / pixels - (2 * fadeEnd - 1) * span
    const to = (Math.min(pixels, center + half) + pad) / pixels + span
    const path = new Path2D()
    curve(path, link)
    // Preserve the original phase even when earlier paths are off screen.
    visible.push({ link, tone, dx, dy, span, period, from, to, path, phase: i * 0.61803 })
  }
  return visible
}

function paintMotion(ctx, layout, paths, camera, time, highlight, labels, colors, starRadius) {
  const { width, height } = layout
  const { k, x, y } = camera
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(k, k)
  if (labels?.length) {
    ctx.beginPath()
    ctx.rect(-x / k, -y / k, width / k, height / k)
    for (const box of labels) ctx.rect((box.x - x) / k, (box.y - y - 15) / k, box.w / k, 30 / k)
    ctx.clip('evenodd')
  }
  for (const { link, tone, dx, dy, span, period, from, to, path, phase } of paths) {
    const t = ((time / period + phase) % 1) * (1 + 2 * span) - span
    if (t < from || t > to) continue
    const { a, b } = link
    const gradient = ctx.createLinearGradient(
      a.x + (t - span) * dx,
      a.y + (t - span) * dy,
      a.x + (t + span) * dx,
      a.y + (t + span) * dy,
    )
    const hue = colors.stream[tone]
    gradient.addColorStop(0, hue + '00')
    gradient.addColorStop(0.24, hue + '44')
    gradient.addColorStop(0.45, hue + 'cc')
    gradient.addColorStop(0.5, colors.dark ? '#f0fff9' : hue)
    gradient.addColorStop(0.58, hue + '52')
    gradient.addColorStop(fadeEnd, hue + '00')
    gradient.addColorStop(1, hue + '00')
    ctx.strokeStyle = gradient
    ctx.lineWidth = (highlight ? 5 : 3.5) / k
    ctx.globalAlpha = colors.dark ? 0.16 : 0.12
    ctx.stroke(path)
    ctx.lineWidth = (highlight ? 1.7 : 1.2) / k
    ctx.globalAlpha = highlight ? 1 : 0.85
    ctx.stroke(path)
    // A light follows the actual curved dependency, not the straight chord.
    if (t > 0 && t < 1) {
      const v = 1 - t
      const px = v * v * a.x + 2 * v * t * link.x + t * t * b.x
      const py = v * v * a.y + 2 * v * t * link.y + t * t * b.y
      const alpha = Math.min(1, t * 9, v * 9)
      glow(ctx, px, py, (highlight ? 12 : 8) / k, hue, alpha * (colors.dark ? 0.78 : 0.4))
      ctx.globalAlpha = alpha
      ctx.fillStyle = colors.dark ? '#f3fff9' : hue
      ctx.beginPath()
      ctx.arc(px, py, (highlight ? 2.1 : 1.55) / k, 0, tau)
      ctx.fill()
    }
  }
  if (starRadius) {
    const goal = layout.graph.goal
    const pulse = (0.5 - 0.5 * Math.cos((tau * time) / 2400)) ** 2
    glow(ctx, goal.x, goal.y, starRadius * (4 + pulse * 3), colors.glow, 0.38 * pulse)
    star(ctx, goal, starRadius * (2.7 + pulse * 0.8), colors.rest, pulse)
    star(ctx, goal, starRadius * (0.95 + pulse * 0.85), '#fffcdd', pulse)
  }
  ctx.restore()
}

function coversViewport(cache, camera, width, height) {
  const k = camera.k / cache.k
  if (k > 4) return false
  if (cache.k === 1) return true
  const x = camera.x - k * cache.x
  const y = camera.y - k * cache.y
  return x <= 0 && y <= 0 && x + k * width >= width && y + k * height >= height
}

const disc = (radius, [x, y]) => `circle(${radius}px at ${x}px ${y}px)`

// How far a preview reaches on screen from the lemma it belongs to.
function reachOf({ width, height }, camera, trace, labels, [x, y]) {
  let reach = 40
  for (const n of trace.nodes) {
    const [u, v] = camera.apply([n.x, n.y])
    reach = Math.max(
      reach,
      Math.hypot(Math.max(0, Math.min(width, u)) - x, Math.max(0, Math.min(height, v)) - y),
    )
  }
  for (const box of labels)
    reach = Math.max(reach, Math.hypot(Math.max(x - box.x, box.x + box.w - x), Math.abs(box.y - y) + 16))
  return reach + 24
}

export function mountAtlas(
  { picture, canvas, trails, particles, preview, lens, veil, cursor },
  layout,
  initial,
  callbacks,
  saved,
) {
  const { width, height } = layout
  const native = Math.min(2, Math.max(width < 720 ? 1.6 : 1, window.devicePixelRatio || 1))
  let ratio, due, ctx, traceLayer, veilLayer, fx
  function context(el, density = ratio) {
    el.width = Math.max(1, Math.round(width * density))
    el.height = Math.max(1, Math.round(height * density))
    const ctx = el.getContext('2d')
    ctx.setTransform(el.width / width, 0, 0, el.height / height, 0, 0)
    return ctx
  }
  // Keep the graph, camera and hit tests in CSS pixels. Only the backing
  // stores change. A still map needs no full-size animation layers.
  function setBudget(level) {
    const still = level === 'low'
    const density = still ? 1 : native
    due = pacer(120)
    veilLayer = context(veil, still ? 0 : density)
    fx = context(particles, still ? 0 : Math.min(density, 1.25))
    if (density === ratio) return false
    ratio = density
    ctx = context(canvas)
    traceLayer = context(trails)
    return true
  }
  setBudget(initial.level)
  // The shade has no fine detail. Repaint it at the plain screen resolution.
  const lensLayer = context(lens, 1)
  const surface = select(canvas)
  let colors = atlasPalette(canvas, initial.night)
  let camera = restoreCamera(layout, initial.fit, saved),
    destination,
    view = initial,
    lights = [],
    starRadius = 0,
    targets,
    frame,
    moving = false
  let pointed = null,
    indicated = null,
    pendingNode,
    hoverTimer,
    leaveTimer,
    behind = null,
    labels = [],
    previewLights = [],
    preparedLights
  function tick(now) {
    if (due(now)) {
      preparedLights ??= motionPaths(pointed ? previewLights : lights, layout, camera, !!pointed)
      paintMotion(
        fx,
        layout,
        preparedLights,
        camera,
        now,
        pointed,
        pointed && labels,
        colors,
        pointed ? 0 : starRadius,
      )
    }
    frame = requestAnimationFrame(tick)
  }
  function syncLights() {
    preparedLights = null
    if (frame != null) {
      cancelAnimationFrame(frame)
      frame = null
      fx.clearRect(0, 0, width, height)
    }
    if (view.motion && !moving && (pointed ? previewLights.length : lights.length || starRadius))
      frame = requestAnimationFrame(tick)
  }
  // Fade the streams in again whenever they start to follow other paths.
  function changeLights() {
    syncLights()
    if (frame != null)
      particles.animate({ opacity: [0, 1] }, { duration: 420, delay: pointed ? 160 : 0, fill: 'backwards' })
  }

  // The ring around a route glides after the pointer, and the shade behind a
  // preview closes in and lifts with it. Neither repaints the catalogue.
  let seen = { x: 0, y: 0, r: 0, ring: 0, shade: 0 },
    aim = seen,
    lensFrame,
    lensTime
  function glide(now) {
    const seconds = Math.min(0.05, lensTime ? (now - lensTime) / 1000 : 1 / 120)
    lensTime = now
    let busy = false
    for (const [key, rate, near] of [
      ['x', 17, 0.2],
      ['y', 17, 0.2],
      ['r', 17, 0.2],
      ['ring', 15, 0.01],
      ['shade', 13, 0.006],
    ]) {
      seen[key] = approach(seen[key], aim[key], seconds, rate, near)
      busy ||= seen[key] !== aim[key]
    }
    paintLens(lensLayer, layout, seen, colors)
    lensFrame = busy ? requestAnimationFrame(glide) : null
    if (!busy) lensTime = null
  }
  function look(route, shade = 0, now = !view.motion || moving) {
    aim = route
      ? { x: camera.applyX(route.cx), y: camera.applyY(route.cy), r: route.radius * camera.k, ring: 1, shade }
      : { ...aim, ring: 0, shade }
    // A ring that is not on screen yet opens in its place.
    if (seen.ring < 0.04) seen = { ...seen, x: aim.x, y: aim.y, r: aim.r * 0.9 }
    if (!now) {
      lensFrame ??= requestAnimationFrame(glide)
      return
    }
    cancelAnimationFrame(lensFrame)
    lensFrame = lensTime = null
    seen = { ...aim }
    paintLens(lensLayer, layout, seen, colors)
  }
  function indicate(route, force = false) {
    if (!force && indicated === route) return
    indicated = route
    callbacks.route(route)
    if (!pointed) look(route)
  }

  // What disappears moves to a layer of its own. There it can still return to
  // its lemma or dissolve, while the layers below already show the next state.
  let veilCamera, fading, growth
  function part(layers, frames, timing) {
    fading?.cancel()
    veilLayer.clearRect(0, 0, width, height)
    for (const layer of layers) veilLayer.drawImage(layer, 0, 0, width, height)
    veilCamera = camera
    veil.style.transform = ''
    veil.hidden = false
    fading = veil.animate(frames, { ...timing, fill: 'forwards' })
    fading.onfinish = () => {
      veil.hidden = true
      fading.cancel()
    }
  }
  function followCamera() {
    if (veil.hidden) return
    const k = camera.k / veilCamera.k
    const x = camera.x - k * veilCamera.x,
      y = camera.y - k * veilCamera.y
    veil.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${k})`
  }
  // Lines, points and names grow out of the lemma and return to it.
  function grow(trace) {
    const at = camera.apply([trace.node.x, trace.node.y])
    const reach = reachOf(layout, camera, trace, labels, at)
    growth = {
      at,
      reach,
      run: view.motion
        ? trails.animate(
            { clipPath: [disc(12, at), disc(reach, at)] },
            { duration: Math.min(640, 260 + reach * 0.55), easing: 'cubic-bezier(.22,.61,.2,1)' },
          )
        : null,
    }
  }
  function shrink() {
    if (!growth) return
    const { at, reach, run } = growth
    growth = null
    const progress = run ? (run.effect.getComputedTiming().progress ?? 1) : 1
    if (run) run.cancel()
    if (view.motion && moving)
      part([lens, trails], { opacity: [1, 0] }, { duration: 160, easing: 'ease-out' })
    else if (view.motion)
      part(
        [trails],
        { clipPath: [disc(12 + (reach - 12) * progress, at), disc(9, at)], opacity: [1, 0.9, 0] },
        { duration: Math.min(330, 190 + reach * 0.2), easing: 'cubic-bezier(.45,0,.6,.75)' },
      )
    traceLayer.clearRect(0, 0, width, height)
  }
  // Let the last picture of the map dissolve into the next one. The new one is
  // nearly opaque long before the old one has gone, so shared points stay lit.
  function dissolve() {
    if (!view.motion) return
    const flying = !preview.hidden
    part(flying ? [] : [canvas, lens, trails], { opacity: [1, 0] }, { duration: 340, easing: 'ease-in-out' })
    if (flying) {
      veilLayer.save()
      veilLayer.translate(shown.x, shown.y)
      veilLayer.scale(shown.k, shown.k)
      veilLayer.drawImage(preview, 0, 0, width, height)
      veilLayer.restore()
    }
    picture.animate({ opacity: [0, 1] }, { duration: 340, easing: 'cubic-bezier(.2,.8,.4,1)' })
  }
  // One non-interactive ring marks a hit immediately. Never redraw the
  // catalogue or trace a chain while the mouse is crossing nearby nodes.
  let returning
  function placeCursor(node, back = false) {
    if (!cursor) return
    returning?.cancel()
    returning = null
    cursor.hidden = !node
    if (!node) return
    const [x, y] = camera.apply([node.x, node.y])
    cursor.style.left = x + 'px'
    cursor.style.top = y + 'px'
    if (!back && view.motion)
      cursor.animate(
        { scale: [0.35, 1], opacity: [0, 1] },
        { duration: 180, easing: 'cubic-bezier(.2,.8,.3,1)' },
      )
    if (back) {
      returning = cursor.animate(
        [
          { scale: 1, opacity: 1 },
          { scale: 2.15, opacity: 0.84, offset: 0.42 },
          { scale: 2.7, opacity: 0 },
        ],
        { duration: 450, easing: 'ease-out', fill: 'forwards' },
      )
      returning.onfinish = () => {
        cursor.hidden = true
        returning?.cancel()
        returning = null
      }
    }
  }
  function groupAt(x, y) {
    const route = routeAt(layout, x, y)
    return route?.items.length > 1 && route.field !== 'external' ? route : null
  }
  function pointAt(node, route = null, dissolved = false) {
    placeCursor(null)
    clearTimeout(hoverTimer)
    clearTimeout(leaveTimer)
    leaveTimer = pendingNode = null
    if ((pointed?.node ?? null) === node) {
      if (!node) indicate(route)
      return
    }
    if (dissolved) {
      growth?.run?.cancel()
      growth = null
      traceLayer.clearRect(0, 0, width, height)
      look(null, 0, true)
    } else shrink()
    if (node) {
      const trace = previewTrace(layout, node)
      const group = groupAt(node.x, node.y)
      trace.paths = trace.paths.map(({ link, side, depth }) => ({
        link,
        tone: side === 'before' ? 'upstream' : 'downstream',
        direct: depth === 0,
      }))
      trace.panel = choosePanel(layout, camera, trace, pointed?.panel)
      pointed = trace
      labels = paintPreview(traceLayer, layout, camera, trace, colors)
      indicate(group)
      look(group, node.linked || node.origin || node.cuts?.length ? 0.8 : 0.48)
      grow(trace)
      previewLights = flowPaths(trace.paths, camera.k, width, true)
      callbacks.hover({ ...trace, point: camera.apply([node.x, node.y]) })
    } else {
      pointed = null
      indicate(route, true)
      callbacks.hover(null)
    }
    changeLights()
  }

  function clearHover() {
    if (pendingNode || pointed || indicated) pointAt(null)
  }
  // Crossing a gap between two lemmas does not close the preview.
  function leaveSoon(route) {
    placeCursor(null)
    clearTimeout(hoverTimer)
    pendingNode = null
    behind = route
    if (!pointed) indicate(route)
    else leaveTimer ??= setTimeout(() => pointAt(null, behind), 120)
  }
  const intents = new AbortController()
  for (const type of ['scroll', 'blur', 'pagehide'])
    window.addEventListener(type, clearHover, { passive: true, signal: intents.signal })
  // Keep one viewport-sized texture, regardless of zoom. At high magnification
  // cache a wider area around the camera so pans stay sharp without repainting
  // thousands of links and labels on every device event.
  let buffer, cached, overviewReady, dirty, cameraFrame, searchTimer, pendingClick, shown, waiting
  let lastScale = +camera.k.toFixed(3),
    lastScaleTime = 0
  function reportScale(final) {
    const k = +camera.k.toFixed(3)
    if (lastScale === k) return
    const now = performance.now()
    if (!final && lastScale !== 1 && now - lastScaleTime < 100) return
    lastScale = k
    lastScaleTime = now
    callbacks.scale(k)
  }
  // The whole map takes thousands of points and halos to paint. Keep the plain
  // picture: to return to, and as the faint ground behind a selection.
  let plain
  function render(target, at, scale) {
    const home = at.k === 1 && !at.x && !at.y
    const simple = !view.focus && !view.matches && !view.highlight && !view.searching
    const fits =
      home && plain?.colors === colors && plain.edges === view.edges && plain.linkedOnly === view.linkedOnly
    if (fits && simple) {
      target.clearRect(0, 0, width, height)
      target.globalAlpha = 1
      target.drawImage(plain.layer.canvas, 0, 0, width, height)
      return plain.scene
    }
    const scene = paint(target, layout, at, view, colors, scale, fits ? plain.layer.canvas : null)
    if (home && simple && scene) {
      const layer = plain?.layer ?? context(document.createElement('canvas'))
      layer.clearRect(0, 0, width, height)
      layer.drawImage(target.canvas, 0, 0, width, height)
      plain = { layer, scene, colors, edges: view.edges, linkedOnly: view.linkedOnly }
    }
    return scene
  }
  function draw() {
    dirty = false
    overviewReady = camera.k === 1 && !camera.x && !camera.y
    const scene = render(ctx, camera)
    callbacks.badges(scene.badges)
    lights = scene.lights
    starRadius = scene.starRadius
    targets = scene.targets
    syncLights()
  }
  function renderCamera() {
    cameraFrame = null
    if (!cached || !coversViewport(cached, camera, width, height)) {
      const k = camera.k <= 4 ? 1 : camera.k / 2
      const [x, y] = camera.invert([width / 2, height / 2])
      cached = k === 1 ? zoomIdentity : zoomIdentity.translate(width / 2 - x * k, height / 2 - y * k).scale(k)
      buffer ??= context(preview)
      if (overviewReady && k === 1) {
        buffer.clearRect(0, 0, width, height)
        buffer.drawImage(canvas, 0, 0, width, height)
      } else render(buffer, cached, k === 1 ? 1 : camera.k)
    }
    const k = camera.k / cached.k
    const x = camera.x - k * cached.x
    const y = camera.y - k * cached.y
    preview.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${k})`
    shown = { k, x, y }
    followCamera()
    preview.hidden = false
    canvas.style.opacity = '0'
    reportScale(false)
  }
  const controller = zoom()
    .scaleExtent([view.fit?.min ?? 1, maxZoom])
    .extent(() => {
      const bounds = view.fit ? layout.room : layout
      return [
        [0, 0],
        [bounds.width, bounds.height],
      ]
    })
    .constrain((transform) => constrainCamera(layout, view.fit, transform))
    .filter((e) => {
      // D3 cancels touchmove once a gesture starts. Keep one finger free for
      // page scrolling until a second finger joins or the map is enlarged.
      if (e.type === 'touchstart') return view.full || camera.k > (view.fit?.min ?? 1) || e.touches.length > 1
      if (e.type === 'wheel') return e.ctrlKey || e.metaKey || view.full || document.activeElement === canvas
      return !e.button
    })
    .on('zoom', ({ transform }) => {
      if (transform.k === camera.k && transform.x === camera.x && transform.y === camera.y) return
      // Pressing a button alone moves nothing, so it leaves the preview open.
      if (!moving) {
        moving = true
        pointAt(null)
        syncLights()
      }
      camera = transform
      dirty = true
      if (cameraFrame == null) cameraFrame = requestAnimationFrame(renderCamera)
    })
    .on('end', () => {
      destination = null
      if (!moving) return
      moving = false
      cancelAnimationFrame(cameraFrame)
      cameraFrame = null
      preview.hidden = true
      canvas.style.opacity = ''
      reportScale(true)
      if (dirty) draw()
      changeLights()
      if (waiting) track(waiting)
    })
  surface.call(controller).on('dblclick.zoom', null).property('__zoom', camera)
  callbacks.scale(lastScale)
  draw()

  function repaint() {
    cached = null
    overviewReady = false
    dirty = true
    if (moving) {
      if (cameraFrame == null) cameraFrame = requestAnimationFrame(renderCamera)
      return
    }
    if (pointed) labels = paintPreview(traceLayer, layout, camera, pointed, colors)
    paintLens(lensLayer, layout, seen, colors)
    draw()
  }

  function fly(target) {
    surface.interrupt()
    destination = null
    if (target.k === camera.k && camera.x === target.x && camera.y === target.y) return
    destination = target
    const dest = view.motion ? surface.transition().duration(660).ease(easeCubicInOut) : surface
    dest.call(controller.transform, target)
  }
  function eventPoint(event) {
    const box = canvas.getBoundingClientRect()
    return [
      ((event.clientX - box.left) * width) / box.width,
      ((event.clientY - box.top) * height) / box.height,
    ]
  }
  function pick(event, [x, y], hover = false) {
    const radius =
      (event.pointerType === 'touch'
        ? 18
        : hover
          ? Math.min(9, Math.max(3, layout.spacing * camera.k * 0.4))
          : 10) / camera.k
    return findAtlasNode(layout.tree, dirty ? view : { matches: targets }, x, y, radius)
  }
  function track(e) {
    // A pointer may come to rest before the map does. It counts once that stops.
    waiting = moving ? e : null
    if (moving || e.pointerType === 'touch' || e.buttons) return
    // A miss still needs the local disk. Share the one layout read and
    // inverse transform with the node hit test, before writing any styles.
    const point = camera.invert(eventPoint(e))
    const n = pick(e, point, true)
    const shape = n ? 'pointer' : 'grab'
    if (canvas.style.cursor !== shape) canvas.style.cursor = shape
    // Keep neighbours clickable without covering the pinned paths or search results.
    if (view.focus || view.searching) return
    if (!n) {
      leaveSoon(groupAt(...point))
      return
    }
    // Small movements over the same lemma must not restart the timer.
    if (n === pendingNode) return
    clearTimeout(hoverTimer)
    clearTimeout(leaveTimer)
    leaveTimer = pendingNode = null
    if (n === pointed?.node) {
      placeCursor(null)
      return
    }
    pendingNode = n
    placeCursor(n)
    if (!pointed) indicate(groupAt(n.x, n.y))
    // An open preview moves on sooner than the first one appears.
    const wait = pointed ? 60 : layout.spacing * camera.k < 14 ? 150 : 100
    hoverTimer = setTimeout(() => pointAt(n), wait)
  }
  surface
    .on('pointermove.atlas', track)
    .on('pointerleave.atlas', () => {
      waiting = null
      leaveSoon(null)
    })
    .on('pointercancel.atlas', clearHover)
    .on('click.atlas', (e) => {
      if (e.defaultPrevented || moving) return
      // Give double-click precedence over picking a dot in a dense region.
      clearTimeout(pendingClick)
      const n = pick(e, camera.invert(eventPoint(e)))
      if (n && n !== view.focus?.node && view.motion) placeCursor(n, true)
      pendingClick = setTimeout(
        () => {
          if (n) callbacks.pick(n)
          else if (view.focus || view.matches) callbacks.clear()
        },
        e.detail ? 225 : 0,
      )
    })
    .on('dblclick.atlas', (e) => {
      clearTimeout(pendingClick)
      const [x, y] = camera.invert(eventPoint(e))
      const area = view.fit ? layout.room : layout
      fly(
        constrainCamera(
          layout,
          view.fit,
          cameraAt(x, y, Math.min(maxZoom, camera.k * 2.6), area.width / 2, area.height / 2),
        ),
      )
    })
  return {
    update(next) {
      const previous = view
      view = next
      if (previous.motion && !next.motion) {
        // Finish an in-flight zoom at its intended destination, without
        // interrupting a real pan or dismissing the preview under the pointer.
        if (destination) fly(destination)
        if (lensFrame != null) look(indicated, aim.shade, true)
        if (returning) placeCursor(null)
        for (const layer of [picture, particles, trails, veil, cursor])
          for (const run of layer?.getAnimations() ?? []) run.cancel()
        veil.hidden = true
      }
      const recolor = previous.night !== next.night
      const resized = previous.level !== next.level && setBudget(next.level)
      if (recolor) {
        // The disappearing layer alone contains a frozen copy of the old
        // palette. Leave the active hover, camera and running gestures alone.
        fading?.cancel()
        veil.hidden = true
        colors = atlasPalette(canvas, next.night)
      }
      if (resized) {
        plain = null
        if (buffer) buffer = context(preview)
      }
      if (resized || recolor) repaint()
      const selectionChanged = previous.matches !== next.matches || previous.focus !== next.focus
      // Typing only repaints the map once it pauses.
      const typing = next.searching && selectionChanged
      if (selectionChanged) {
        if (!typing) dissolve()
        pointAt(null, null, !typing && view.motion)
      }
      if (
        !selectionChanged &&
        previous.edges === next.edges &&
        previous.highlight === next.highlight &&
        previous.deep === next.deep &&
        previous.linkedOnly === next.linkedOnly
      ) {
        if (previous.motion !== next.motion) syncLights()
        return
      }
      if (!selectionChanged) dissolve()
      cached = null
      overviewReady = false
      dirty = true
      clearTimeout(searchTimer)
      if (previous.fit !== next.fit) {
        controller.scaleExtent([next.fit?.min ?? 1, maxZoom])
        if (next.fit) fly(next.fit.target)
        else if (next.searching) fly(zoomIdentity)
      }
      // A flight that is about to start paints the new view itself.
      if (moving || destination || !dirty) return
      // The result list and hit tests use the latest query immediately.
      // Batch only the expensive redraw of the background during typing.
      if (typing) {
        searchTimer = setTimeout(() => {
          if (!dirty || moving) return
          dissolve()
          draw()
        }, 110)
      } else draw()
    },
    pulse(id) {
      if (
        !moving &&
        view.motion &&
        view.focus?.node.id === id &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        placeCursor(view.focus.node, true)
    },
    snapshot() {
      // A resize may interrupt a button animation before its final frame.
      return saveCamera(layout, view.fit, destination ?? camera)
    },
    zoom(factor) {
      fly(zoomCamera(layout, view.fit, camera, factor))
    },
    reset() {
      fly(zoomIdentity)
    },
    indicate,
    // Where a lemma is on screen at this moment.
    where: (node) => camera.apply([node.x, node.y]),
    field({ x, y, radius }) {
      const k = Math.max(1.5, Math.min(maxZoom, (0.47 * Math.min(width, height)) / radius))
      fly(constrainCamera(layout, null, cameraAt(x, y, k, width / 2, height / 2)))
    },
    destroy() {
      intents.abort()
      placeCursor(null)
      clearTimeout(hoverTimer)
      clearTimeout(leaveTimer)
      clearTimeout(pendingClick)
      clearTimeout(searchTimer)
      cancelAnimationFrame(cameraFrame)
      cancelAnimationFrame(lensFrame)
      growth?.run?.cancel()
      fading?.cancel()
      veil.hidden = true
      preview.hidden = true
      canvas.style.opacity = ''
      controller.on('zoom', null).on('end', null)
      surface.interrupt().on('.zoom', null).on('.atlas', null)
      cancelAnimationFrame(frame)
    },
  }
}
