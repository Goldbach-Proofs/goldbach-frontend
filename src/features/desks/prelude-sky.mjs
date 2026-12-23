import { createOrrery } from './prelude-map.mjs'
import { pairs as initialPairs } from './prelude.mjs'

const pi = Math.PI,
  tau = 2 * pi,
  sin = Math.sin,
  cos = Math.cos
const clamp = (n) => Math.min(1, Math.max(0, n))
const lerp = (x, y, t) => x + (y - x) * t
// Keep text in CSS pixels and lower only the cost of the painted layer.
const budgets = {
  high: { dpr: 2, pixels: 4200000, keep: 11, dust: 156, strands: 4 },
  balanced: { dpr: 1.5, pixels: 2000000, keep: 7, dust: 112, strands: 3 },
  low: { dpr: 1.25, pixels: 1200000, keep: 4, dust: 72, strands: 2 },
}
function smooth(a, b, n) {
  const k = clamp((n - a) / (b - a))
  return k * k * (3 - 2 * k)
}

// A single particle set forms the sphere, prime arcs, infinity symbol and research areas.
// Motion is a function of scroll position, so reversing it needs no animation queue.
export function createSky(canvas) {
  const screen = canvas.getContext('2d')
  if (!screen) return null
  let ctx = screen
  let W = 0,
    H = 0,
    mobile = false,
    dpr = 1,
    cx = 0,
    cy = 0,
    R = 0,
    base = 0,
    span = 0,
    loopX = 0,
    loopY = 0,
    loopW = 0,
    loopH = 0,
    clusters = [],
    dial,
    dots
  let pairs = initialPairs,
    target = 100
  let dark = false,
    chosen = 0,
    orrery
  let lastPair = '',
    pairedAt = 0
  const fieldLight = new Float32Array(5)
  const colors = {},
    translucent = {}
  let seed = 17091696
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const count = canvas.clientWidth <= 760 ? 1320 : 2688
  const allPoints = Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count,
      k = Math.sqrt(1 - y * y),
      a = i * 2.39996323
    const s = random(),
      group = s < 0.132 ? 0 : s < 0.635 ? 1 : s < 0.757 ? 2 : s < 0.826 ? 3 : 4
    const theta = random() * tau,
      speed = 0.12 + 0.9 * random()
    return {
      x: k * cos(a),
      y,
      z: k * sin(a),
      a: random(),
      b: random(),
      e: random(),
      index: i,
      ux: sin(theta),
      uy: cos(theta),
      via: (i + random()) / count,
      group,
      vx: cos(theta) * speed,
      vy: sin(theta) * speed,
      star: random() > 0.74,
    }
  })
  const stars = Array.from({ length: budgets.high.dust }, () => [random(), random(), random()])
  let budget = budgets.high,
    points = allPoints,
    dust = stars
  function resize(model, example, share = 1, level = 'high') {
    pairs = example.pairs
    target = example.n
    W = canvas.clientWidth
    H = canvas.clientHeight
    if (!W || !H) return
    dark = document.documentElement.dataset.theme === 'dark'
    const style = getComputedStyle(canvas)
    for (const key of ['ink', 'sub', 'metal', 'sea', 'paper']) {
      const rgb = style.getPropertyValue('--star-' + key).trim()
      colors[key] = 'rgb(' + rgb + ')'
      translucent[colors[key]] = 'rgb(' + rgb + ' / 0)'
    }
    if (budget !== budgets[level]) {
      budget = budgets[level]
      // Eleven is coprime with every possible arc count (1–6). Sampling
      // every second or third particle would leave some arcs completely bare.
      points = budget === budgets.high ? allPoints : allPoints.filter((p) => p.index % 11 < budget.keep)
      dust = stars.slice(0, budget.dust)
    }
    dpr = Math.min(devicePixelRatio || 1, budget.dpr, Math.sqrt(budget.pixels / (W * H))) * share
    if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr)
    if (canvas.height !== Math.round(H * dpr)) canvas.height = Math.round(H * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    mobile = window.matchMedia('(max-width: 760px)').matches
    cx = W * (mobile ? 0.5 : 0.725)
    cy = H * (mobile ? 0.726 : 0.5)
    R = Math.min(W * (mobile ? 0.316 : 0.192), H * (mobile ? 0.207 : 0.39))
    span = Math.min(W * (mobile ? 0.395 : 0.217), H * (mobile ? 0.307 : 0.376))
    base = H * (mobile ? 0.817 : 0.643)
    loopX = W * 0.5
    loopY = H * (mobile ? 0.666 : 0.713)
    loopW = Math.min(W * (mobile ? 0.402 : 0.347), H * (mobile ? 0.47 : 0.62))
    loopH = Math.min(loopW * (mobile ? 0.425 : 0.333), H * 0.194)
    orrery = createOrrery(ctx, W, H, mobile, model, { glow, disk, star, path, dust })
    clusters = orrery.fields
    for (const link of canvas.parentElement.querySelectorAll('.prelude-field')) {
      const { x, y, r } = clusters[Number(link.dataset.field)]
      link.style.setProperty('--orbit-x', x + 'px')
      link.style.setProperty('--orbit-y', y + 'px')
      link.style.setProperty('--orbit-r', r + 'px')
    }
    for (const p of points) {
      p.j = p.index % pairs.length
      const width = arcRadius(p.j)
      const angle = pi * p.via
      const jitter = (p.a - 0.5) * Math.min(12, width * 0.12)
      p.ax = cx - cos(angle) * (width + jitter)
      p.ay = base - sin(angle) * (0.95 * width + jitter)
    }
    // What keeps its shape is drawn once and shown again in every frame.
    const rim = R * 1.16 + 8
    dial = picture(cx - rim, cy - rim, rim * 2, rim * 2, paintDial)
    dots = picture(mobile ? 0 : W * 0.31, 0, W, H, paintDots)
  }
  // The edges fall on whole pixels, so at rest the copy is exact.
  function picture(left, top, width, height, paint) {
    const el = document.createElement('canvas')
    const x = Math.floor(left * dpr),
      y = Math.floor(top * dpr)
    el.width = Math.min(canvas.width - x, Math.ceil(width * dpr) + 1)
    el.height = Math.ceil(height * dpr) + 1
    ctx = el.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, -x, -y)
    paint()
    ctx = screen
    return { el, x: x / dpr, y: y / dpr, w: el.width / dpr, h: el.height / dpr }
  }
  function show({ el, x, y, w, h }, a) {
    ctx.globalAlpha = clamp(a)
    ctx.drawImage(el, x, y, w, h)
  }
  function glow(x, y, r, c, a) {
    if (a < 0.003 || r <= 0) return
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, c)
    g.addColorStop(1, translucent[c] ?? c + '00')
    ctx.globalAlpha = clamp(a)
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  function path(c, w, a) {
    // Up to one device pixel (also when rotated) the browser draws a hairline.
    // Anything wider is filled as a shape, at many times the cost. A line that
    // is just too wide for it looks the same slightly thinner and stronger.
    const hair = 0.89 / dpr
    const ink = (a * w) / hair
    const fine = w > hair && w < hair * 1.6 && ink <= 1
    ctx.strokeStyle = c
    ctx.globalAlpha = clamp(fine ? ink : a)
    ctx.lineWidth = fine ? hair : w
    ctx.stroke()
  }
  function line(x, y, x1, y1, c, w, a) {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x1, y1)
    path(c, w, a)
  }
  function disk(x, y, r, c, a) {
    ctx.fillStyle = c
    ctx.globalAlpha = clamp(a)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, tau)
    ctx.fill()
  }
  function ellipse(x, y, rx, ry, tilt, c, w, a) {
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, tilt, 0, tau)
    path(c, w, a)
  }
  function star(x, y, r, c, a) {
    glow(x, y, r * 2.5, c, 0.28 * a * 1.15)
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const k = i % 2 ? 0.19 : 1
      ctx.lineTo(x + cos((i * pi) / 4) * k * r, y + sin((i * pi) / 4) * k * r)
    }
    ctx.closePath()
    ctx.fillStyle = c
    ctx.globalAlpha = clamp(a)
    ctx.fill()
    disk(x, y, r * 0.13, colors.ink, a)
  }
  function paintDots() {
    const step = mobile ? 25 : 33
    ctx.fillStyle = colors.sub
    for (let x = (W * 0.5) % step; x < W; x += step) {
      ctx.globalAlpha = 0.16 * (mobile ? 1 : smooth(0.31, 0.58, x / W))
      for (let y = (H * 0.5) % step; y < H; y += step) ctx.fillRect(x, y, 1, 1)
    }
  }
  // Rings and 120 ticks around the globe.
  function paintDial() {
    const c = colors
    ctx.translate(cx, cy)
    ctx.rotate(-0.32)
    ellipse(0, 0, R, R, 0, c.sea, 0.75, 0.57)
    ellipse(0, 0, R * 1.026, R * 1.026, 0, c.sea, 0.65, 0.25)
    ellipse(0, 0, R * 1.16, R * 1.16, 0, c.metal, 0.65, 0.26)
    ctx.setLineDash([1, 6])
    ellipse(0, 0, R * 1.1, R * 1.1, 0, c.sea, 1, 0.56)
    ctx.setLineDash([])
    for (let i = 0; i < 120; i++) {
      const th = (i * tau) / 120,
        big = i % 10 === 0,
        l = R * 1.16 + (big ? 6 : 2)
      line(
        R * 1.16 * cos(th),
        R * 1.16 * sin(th),
        l * cos(th),
        l * sin(th),
        big ? c.metal : c.sub,
        big ? 1 : 0.57,
        big ? 0.78 : 0.42,
      )
    }
  }
  function background(t, f, opening, pair, graph, flight) {
    const c = colors
    glow(cx, cy, R * 1.74, c.sea, (dark ? 0.147 : 0.099) * opening)
    glow(cx - R * 0.47, cy + R * 0.44, R * 1.11, c.metal, 0.078 * opening)
    glow(cx, base, span * 1.31, c.sea, 0.11 * pair)
    glow(W * 0.5, H * 0.5, W * 0.54, c.sea, 0.082 * (graph + flight))
    if (flight < 1) show(dots, 1 - flight)
    for (let i = 0; i < dust.length; i++) {
      const [x, y, z] = dust[i]
      const mask = lerp(mobile ? smooth(0.41, 0.6, y) : smooth(0.33, 0.68, x), 1, f)
      if (mask < 0.01) continue
      const side = 0.45 + z * 1.1
      if (i % 19 === 0) star(x * W, y * H, 3 + z * 3, i % 2 ? c.metal : c.sea, 0.54 * mask)
      ctx.fillStyle = i % 7 ? c.sea : c.metal
      ctx.globalAlpha = mask * (0.12 + 0.28 * z) * (0.77 + 0.23 * sin(i + z * t))
      ctx.fillRect(x * W + sin(t * 0.2 + i) * 2, y * H, side, side)
    }
  }
  function globe(t, alpha, split, pose) {
    const c = colors,
      swell = 1 + split * 0.1,
      r = R * swell,
      a = alpha
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(split * 0.47 + pose.pitch * 0.21)
    ctx.scale(swell, swell)
    ctx.translate(-cx, -cy)
    show(dial, a)
    ctx.translate(cx, cy)
    ctx.scale(1 / swell, 1 / swell)
    ctx.rotate(-0.32)
    // Illuminate only the rim nearest the pointer, below the type.
    if (pose.light > 0.01) {
      const sun = Math.atan2(pose.pitch, pose.yaw) + 0.32
      const light = pose.light * a
      glow(cos(sun) * r * 0.93, sin(sun) * r * 0.93, r * 0.63, c.sea, 0.32 * light)
      for (let k = 0; k < 32; k++) {
        const th = sun + (k - 16) * 0.048
        ctx.beginPath()
        ctx.arc(0, 0, r * 1.027, th, th + 0.049)
        path(c.metal, 1.55, light * Math.sin((k * pi) / 32) * 0.78)
      }
    }
    // Grazing light on the edge, in front of a family of inclined orbital planes.
    const halo = ctx.createRadialGradient(0, 0, r * 0.74, 0, 0, r * 1.2)
    halo.addColorStop(0, translucent[c.sea])
    halo.addColorStop(0.47, c.sea)
    halo.addColorStop(0.57, c.sea)
    halo.addColorStop(1, translucent[c.sea])
    ctx.globalAlpha = a * (dark ? 0.13 : 0.08)
    ctx.fillStyle = halo
    ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4)
    for (let i = 0; i < 8; i++) {
      const phase = i * 0.14 + t * 0.055
      ctx.beginPath()
      ctx.ellipse(
        0,
        0,
        r * (1.02 + i * 0.03),
        r * (0.66 + 0.045 * cos(phase)),
        0.9 + i * 0.1,
        0.43 + phase,
        1.73 + phase,
      )
      path(c.sea, 0.85, a * (0.14 + 0.13 * cos(i)))
    }
    // Meridians and parallels in a single stroke.
    ctx.beginPath()
    for (let i = 1; i <= 8; i++) {
      const x = r * Math.abs(cos((i * pi) / 8 + t * 0.046 + split * 1.4 - pose.rotation * (1 - split)))
      ctx.moveTo(x, 0)
      ctx.ellipse(0, 0, x, r, 0, 0, tau)
    }
    for (let i = -4; i <= 4; i++) {
      const v = i * 0.192,
        d = Math.sqrt(1 - v * v) * r
      ctx.moveTo(d, v * r * 0.96)
      ctx.ellipse(0, v * r * 0.96, d, d * 0.27, 0, 0, tau)
    }
    path(c.sea, 0.64, 0.2 * a)
    ctx.rotate(-0.14)
    // Two bright ends of the orbit stay diametrically opposite.
    for (let i = 0; i < 2; i++) {
      const theta = -0.28 + i * pi + t * 0.093 + split * 1.76 + pose.rotation * 0.58 * (1 - split)
      for (let j = 0; j < 16; j++) {
        const end = theta - j * 0.042
        ctx.beginPath()
        ctx.ellipse(0, 0, r * 1.34, r * 0.52, 0, end - 0.042, end)
        path(c.metal, 1.65, a * (1 - j / 16) * 0.8)
      }
    }
    ellipse(0, 0, r * 1.34, r * 0.52, 0, c.metal, 0.98, 0.75 * a)
    ellipse(0, 0, r * 1.37, r * 0.54, 0, c.metal, 0.54, 0.32 * a)
    ellipse(0, 0, r * 1.27, r * 0.66, 1.28, c.sea, 0.68, 0.43 * a)
    for (let i = 0; i < 2; i++) {
      const theta = -0.28 + i * pi + t * 0.093 + split * 1.76 + pose.rotation * 0.58 * (1 - split)
      const x = cos(theta) * r * 1.34,
        y = sin(theta) * r * 0.52
      star(x, y, mobile ? 8 : 12, c.metal, a)
      disk(x, y, mobile ? 1.4 : 2.2, c.metal, a)
    }
    ctx.restore()
  }
  const arcRadius = (index) => span * (1 - (2 * pairs[index]) / target)

  // In ellipse coordinates the nested arcs are concentric semicircles.
  // Below the axis only their endpoints count. Keep the DOM buttons for
  // keyboard input and for pairs too close together to distinguish by hand.
  function pickPair(clientX, clientY, slop) {
    const bounds = canvas.getBoundingClientRect()
    const dx = Math.abs(clientX - bounds.left - cx)
    const dy = clientY - bounds.top - base
    if (dy > slop || dx > span + slop || dy < -span - slop) return -1
    const r = Math.hypot(dx, Math.min(dy, 0) / 0.95)
    let best = -1,
      distance = slop
    for (let i = 0; i < pairs.length; i++) {
      const delta = Math.hypot(r - arcRadius(i), Math.max(0, dy))
      if (delta < distance) {
        best = i
        distance = delta
      }
    }
    return best
  }
  function arcs(alpha, elapsed) {
    const c = colors
    const range = span
    line(cx - range, base, cx + range, base, c.sub, 0.82, alpha * 0.61)
    const ticks = Math.min(100, target)
    for (let i = 0; i <= ticks; i++) {
      const x = cx + range * ((2 * i) / ticks - 1),
        len = i % 10 ? 2 : 6
      line(x, base + 1, x, base + len, c.sub, 0.66, alpha * (i % 10 ? 0.42 : 0.75))
    }
    ctx.setLineDash([3, 5])
    line(cx, base - span * 0.95 - 12, cx, base + 7, c.sub, 0.7, 0.63 * alpha)
    ctx.setLineDash([])
    for (let k = 0; k <= pairs.length; k++) {
      const j = k === pairs.length ? chosen : k
      if (k !== pairs.length && k === chosen) continue
      const active = j === chosen,
        width = arcRadius(j)
      const color = active ? c.metal : c.sea
      ctx.beginPath()
      ctx.ellipse(cx, base, width, 0.95 * width, 0, pi, tau)
      path(color, active ? 2.12 : 1, alpha * (active ? 1 : 0.65))
      for (const sign of [-1, 1]) {
        if (width === 0 && sign === 1) continue
        const x = cx + sign * width
        disk(x, base, active ? 5 : 3.5, c.paper, alpha)
        disk(x, base, active ? 3.8 : 2.5, color, alpha)
        if (active) {
          glow(x, base, 13, color, 0.44 * alpha)
          ctx.fillStyle = c.metal
          ctx.globalAlpha = alpha
          ctx.font = '600 15px Georgia,"Times New Roman",serif'
          ctx.textAlign = width === 0 ? 'center' : width < 23 ? (sign === 1 ? 'left' : 'right') : 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(String(sign < 0 ? pairs[j] : target - pairs[j]), x, base + 19)
        }
      }
      if (active) {
        // The two addends trace the same arc from opposite endpoints.
        // Equal primes have only one point on the number line.
        const u = smooth(0, 0.56, elapsed),
          burst = 1 - smooth(0.53, 0.99, elapsed)
        if (width > 1 && burst > 0) {
          for (const side of [-1, 1]) {
            const theta = (1 - u) * pi * 0.5
            const tipX = cx + side * width * sin(theta),
              tipY = base - 0.95 * width * cos(theta)
            ctx.beginPath()
            ctx.ellipse(
              cx,
              base,
              width,
              0.95 * width,
              0,
              side === 1 ? 1.5 * pi + theta : pi,
              side === 1 ? tau : 1.5 * pi - theta,
            )
            path(c.metal, 3.1, alpha * burst * 0.85)
            star(tipX, tipY, 7, c.metal, alpha * burst)
          }
        }
        const impact = width > 1 ? 0.5 : 0
        const pulse = clamp((elapsed - impact) / 0.56)
        if (pulse > 0 && pulse < 1) {
          const peak = base - 0.95 * width
          glow(cx, peak, 41, c.metal, 0.49 * alpha * (1 - pulse))
          ellipse(cx, peak, 3 + pulse * 27, 3 + pulse * 27, 0, c.metal, 1.2, alpha * (1 - pulse))
        }
        const phase = 0.5 + 0.46 * sin(Math.max(0, elapsed - 0.6) * 0.84)
        star(
          cx - width * cos(pi * phase),
          base - 0.95 * width * sin(pi * phase),
          width < 23 ? 4 : 8,
          c.metal,
          alpha * (width > 1 ? 1 - burst : 1),
        )
      }
    }
  }
  function infinity(t, alpha, enter, exit) {
    const c = colors
    // At entry the two halves lie on the selected semicircle. Separate
    // them into a figure eight, then draw the crossing into the map hub.
    const r = arcRadius(chosen)
    const x = lerp(cx, loopX, enter)
    const y =
      lerp(lerp(base, loopY, enter), clusters[1].y, exit) - H * (mobile ? 0.18 : 0.11) * sin(pi * enter)
    const rx = lerp(r, loopW, enter) * (1 - 0.76 * exit)
    const ry = loopH * enter * (1 - 0.68 * exit)
    const arc = 0.95 * r * (1 - enter)
    const traceY = (u) => y + ry * sin(2 * u) - arc * Math.abs(cos(u))
    const light = ctx.createLinearGradient(x - rx, y, x + rx, y)
    light.addColorStop(0, c.sea)
    light.addColorStop(0.36, c.sea)
    light.addColorStop(0.56, c.metal)
    light.addColorStop(1, c.metal)
    glow(x - rx * 0.66, y, ry * 2.2, c.sea, 0.16 * alpha)
    glow(x + rx * 0.66, y, ry * 2.2, c.metal, 0.13 * alpha)
    // A braided lemniscate with counterposed lights. Both trails meet
    // precisely at the crossing, independent of frame rate and scroll speed.
    for (let strand = -budget.strands; strand <= budget.strands; strand++) {
      ctx.beginPath()
      for (let i = 0; i <= 192; i++) {
        const u = (i * tau) / 192
        const z = strand * 0.046 * sin(u)
        ctx.lineTo(x + rx * (sin(u) + z * 0.35 * cos(5 * u + t)), traceY(u) + ry * z * sin(5 * u + t))
      }
      path(light, strand === 0 ? 1.4 : 0.72, alpha * (strand === 0 ? 0.89 : 0.39 - Math.abs(strand) * 0.048))
    }
    for (const k of [0, 1]) {
      const color = k ? c.metal : c.sea
      const u = t * 0.84 + 0.6 + k * pi
      for (let i = 0; i < 28; i++) {
        const a = u - i * 0.028
        const xx = x + rx * sin(a),
          yy = traceY(a)
        line(xx, yy, x + rx * sin(a - 0.028), traceY(a - 0.028), color, 2.7 - i * 0.07, (1 - i / 28) * alpha)
        if (!i) star(xx, yy, mobile ? 7 : 11, color, alpha)
      }
    }
    star(x, traceY(0), (mobile ? 6 : 9) + 2 * cos(2 * t), c.metal, 0.83 * alpha)
  }
  // Particles in flight draw a tail. Collect tails of about the same strength
  // and draw them in one stroke. The same goes for the turned squares of the last scene.
  const tails = new Map()
  const gems = new Float32Array(count * 4)
  function tail(x, y, x1, y1, c, a) {
    let steps = tails.get(c)
    if (!steps) tails.set(c, (steps = Array.from({ length: 12 }, () => [])))
    steps[Math.min(11, Math.floor(a * 12))].push(x, y, x1, y1)
  }
  function drawTails() {
    for (const [c, steps] of tails)
      for (const [i, ends] of steps.entries()) {
        if (!ends.length) continue
        ctx.beginPath()
        for (let k = 0; k < ends.length; k += 4) {
          ctx.moveTo(ends[k], ends[k + 1])
          ctx.lineTo(ends[k + 2], ends[k + 3])
        }
        path(c, 0.76, (i + 0.5) / 12)
        ends.length = 0
      }
  }
  function drawGems(length) {
    ctx.save()
    ctx.rotate(pi / 4)
    ctx.fillStyle = '#ffda9b'
    for (let k = 0; k < length; k += 4) {
      const x = gems[k],
        y = gems[k + 1],
        side = gems[k + 2] * 1.188
      ctx.globalAlpha = gems[k + 3]
      ctx.fillRect((x + y) * Math.SQRT1_2 - side / 2, (y - x) * Math.SQRT1_2 - side / 2, side, side)
    }
    ctx.restore()
  }
  function particles(t, split, enter, exit, flight, pose) {
    let found = 0
    const zoom = (enter + exit) * 0.5
    const onLoop = enter * (1 - exit)
    const loopTurn = t * 0.23,
      lc = cos(loopTurn),
      ls = sin(loopTurn)
    const bank = pose.pitch * 0.21 * (1 - split)
    const c = colors,
      turn = t * 0.046 + split * 1.73 - pose.rotation * (1 - split),
      ca = cos(turn),
      sa = sin(turn)
    const tilt = -0.31 + split * 0.32 + bank,
      ct = cos(tilt),
      st = sin(tilt)
    const light = dark ? 1.16 : 1,
      depth = 0.98
    const swish = sin(pi * split)
    const night = smooth(0.58, 0.95, exit)
    // After a desktop-to-phone resize the original field has twice as many
    // particles. Thin the small spheres gradually instead of respawning them.
    const thin = mobile && count > 1320
    const focus = Math.max(...fieldLight)
    for (let k = 0; k < points.length; k++) {
      const p = points[k],
        i = p.index
      if (thin && night === 1 && i % 2) continue
      const front = p.z * ca + p.x * sa,
        x1 = p.x * ca - p.z * sa
      const y1 = p.y * 0.96 - front * 0.28,
        z = front * 0.96 + p.y * 0.28
      const wide = x1 * ct - y1 * st,
        high = x1 * st + y1 * ct
      const x = cx + R * wide,
        y = cy + R * high
      const a = clamp(split + (p.e - 0.5) * 0.25 * swish)
      const b = clamp(zoom + (p.a - 0.5) * 0.25 * flight)
      const tx = lerp(x, p.ax, a) + (p.b - 0.5) * swish * R * 0.83
      const ty = lerp(y, p.ay, a) - swish * (0.14 + p.a * 0.46) * R
      const ux = p.ux * lc + p.uy * ls,
        uy = p.uy * lc - p.ux * ls
      const scatter = (p.a - 0.5) * (p.e > 0.89 ? 1.1 : 0.26)
      const ix = loopX + loopW * ux + loopH * scatter * uy
      const iy = loopY + loopH * (2 * ux * uy + scatter * ux)
      const arrive = clamp(enter + (p.b - 0.5) * 0.34 * flight * enter)
      const depart = clamp(exit + (p.a - 0.5) * 0.25 * flight * exit)
      const field = clusters[p.group]
      const longitude = p.x * field.spin - p.z * field.turn
      const frontSide = p.x * field.turn + p.z * field.spin
      const mx = field.x + field.r * (longitude * field.ca - p.y * field.sa)
      const my = field.y + field.r * (longitude * field.sa + p.y * field.ca)
      const px = lerp(lerp(tx, ix, arrive), mx, depart) + flight * depth * W * p.vx * 0.52
      const py = lerp(lerp(ty, iy, arrive), my, depart) + flight * depth * H * p.vy * 0.78
      if (px < -5 || px > W + 5 || py < -5 || py > H + 5) continue
      const outer = smooth(0.19, 0.96, wide * wide + high * high)
      const clearText = smooth(0.08, 0.45, Math.abs(high) + Math.abs(wide) * 0.11)
      const baseLight = (0.11 + outer * 0.57 + z * 0.23 + p.a * 0.15) * (0.24 + 0.76 * clearText)
      const isPair = chosen === p.j
      const midLight = (isPair ? 0.42 : 0.17) * (0.35 + 0.9 * p.b)
      let opacity = lerp(lerp(baseLight, midLight, a), 0.33 + 0.6 * p.e, b)
      const edge = Math.max(Math.abs(px / W - 0.5) * 2, Math.abs(py / H - 0.5) * 2)
      opacity = lerp(opacity, (0.12 + 0.68 * p.b) * smooth(0.31, 0.85, edge), flight)
      opacity = lerp(opacity, (dark ? 0.36 : 0.28) + p.e * 0.53, onLoop * (1 - flight))
      if (night > 0) {
        const brightness = field.visible
          ? (0.48 + frontSide * 0.42 + p.e * 0.26) * (1 - focus * 0.45 + 0.65 * fieldLight[p.group])
          : 0
        opacity = lerp(opacity, thin && i % 2 ? 0 : brightness, night)
      }
      opacity = clamp((opacity + 0.13 * swish) * light)
      const gold =
        onLoop > 0.36 + p.e * 0.38
          ? ux > 0.04 || (ux > -0.08 && p.star)
          : b > 0.36 + p.a * 0.28
            ? p.star
            : a > 0.17 + p.e * 0.3
              ? isPair
              : i % 19 === 0
      const color =
        exit > 0.43 + p.e * 0.21
          ? gold
            ? '#ffda9b'
            : p.b > 0.74
              ? '#dafff4'
              : '#78eacd'
          : gold
            ? c.metal
            : c.sea
      const radius =
        lerp(0.65 + p.b * 1.13 + 0.3 * z, 0.73 + p.a * 1.06, b) * (mobile ? 0.82 : 1) +
        flight * p.e * 1.4 +
        night * (0.46 + 0.35 * frontSide)
      if (flight > 0.09 && i % 4 === 0) {
        const length = flight * depth * (6 + p.a * 31)
        tail(px - p.vx * length, py - p.vy * length, px, py, color, opacity * 0.58)
      }
      if (exit > 0.7 && gold) {
        gems[found++] = px
        gems[found++] = py
        gems[found++] = radius
        gems[found++] = opacity
      } else {
        ctx.fillStyle = color
        ctx.globalAlpha = opacity
        ctx.fillRect(px - radius * 0.5, py - radius * 0.5, radius, radius)
      }
      if (i % 113 === 0 && opacity > 0.24 && a < 0.9) star(px, py, 2.4 + p.b * 3, c.metal, opacity)
    }
    if (flight > 0.09) drawTails()
    if (found) drawGems(found)
  }
  let lastTime = 0
  function draw(p, t, selection, pose, hovered, animate) {
    if (!W || !H) return
    chosen = Math.min(selection, pairs.length - 1)
    const a = smooth(0.07, 0.33, p),
      enter = smooth(0.473, 0.609, p),
      exit = smooth(0.663, 0.859, p),
      flight = sin(pi * enter) + sin(pi * exit)
    const pair = smooth(0.23, 0.34, p) * (1 - smooth(0.469, 0.55, p))
    const graph = smooth(0.765, 0.862, p)
    const night = smooth(0.709, 0.787, p)
    const ribbon = smooth(0.473, 0.541, p) * (1 - smooth(0.744, 0.834, p))
    const pairKey = pair > 0.16 ? target + '/' + pairs[chosen] : ''
    if (pairKey !== lastPair) {
      lastPair = pairKey
      pairedAt = t
    }
    const ease = animate ? 1 - Math.exp(-12 * (t - lastTime)) : 1
    lastTime = t
    for (let i = 0; i < 5; i++) fieldLight[i] += (Number(hovered === i) - fieldLight[i]) * ease
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, W, H)
    if (night < 1) background(t, enter, 1 - a, pair, graph, flight)
    // Use the space vacated by the first heading without moving the
    // number line or its hit targets.
    if (a > 0 && a < 1) {
      const shift = Math.pow(sin(pi * a), 3)
      ctx.save()
      ctx.translate((W * 0.5 - cx) * shift, mobile ? -H * 0.17 * shift : 0)
    }
    if (a < 0.999) globe(t, 1 - a, a, pose)
    if (night > 0) orrery.draw(t, night, graph, fieldLight)
    particles(t, a, enter, exit, flight, pose)
    if (a < 1) glow(cx, cy, R * 0.81, colors.paper, (1 - a) * 0.9)
    if (a > 0 && a < 1) ctx.restore()
    if (pair > 0) arcs(pair, animate ? t - pairedAt : 1.1)
    if (flight > 0.12) {
      ctx.save()
      ctx.translate(W * 0.5, H * 0.5)
      ctx.scale(1, mobile ? 0.86 : 0.4)
      glow(0, 0, W * 0.58, colors.paper, flight * 0.62 * (1 - night))
      ctx.restore()
    }
    if (ribbon > 0) infinity(t, ribbon, enter, exit)
  }
  return {
    draw,
    resize,
    pickPair,
    replayPair: () => {
      lastPair = ''
    },
  }
}
