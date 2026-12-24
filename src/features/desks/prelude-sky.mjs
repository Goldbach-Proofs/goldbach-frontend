import { createOrrery } from './prelude-map.mjs'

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

// A single particle set forms the infinity symbol and research areas.
// Motion is a function of scroll position, so reversing it needs no animation queue.
export function createSky(canvas) {
  const screen = canvas.getContext('2d')
  if (!screen) return null
  let ctx = screen
  let W = 0,
    H = 0,
    mobile = false,
    dpr = 1,
    loopX = 0,
    loopY = 0,
    loopW = 0,
    loopH = 0,
    clusters = [],
    dots
  let dark = false,
    orrery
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
  function resize(model, share = 1, level = 'high') {
    W = canvas.clientWidth
    H = canvas.clientHeight
    if (!W || !H) return
    const style = getComputedStyle(canvas)
    dark = style.colorScheme === 'dark'
    for (const key of ['ink', 'sub', 'metal', 'sea', 'paper']) {
      const rgb = style.getPropertyValue('--star-' + key).trim()
      colors[key] = 'rgb(' + rgb + ')'
      translucent[colors[key]] = 'rgb(' + rgb + ' / 0)'
    }
    if (budget !== budgets[level]) {
      budget = budgets[level]
      points = budget === budgets.high ? allPoints : allPoints.filter((p) => p.index % 11 < budget.keep)
      dust = stars.slice(0, budget.dust)
    }
    dpr = Math.min(devicePixelRatio || 1, budget.dpr, Math.sqrt(budget.pixels / (W * H))) * share
    if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr)
    if (canvas.height !== Math.round(H * dpr)) canvas.height = Math.round(H * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    mobile = window.matchMedia('(max-width: 760px)').matches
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
    // What keeps its shape is drawn once and shown again in every frame.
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
  function background(t, f, graph, flight) {
    const c = colors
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
  function infinity(t, alpha, enter, exit) {
    const c = colors
    const x = loopX
    const y = lerp(loopY, clusters[1].y, exit)
    const rx = loopW * (1 - 0.76 * exit)
    const ry = loopH * enter * (1 - 0.68 * exit)
    const traceY = (u) => y + ry * sin(2 * u)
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
  function particles(t, enter, exit, flight) {
    let found = 0
    const zoom = (enter + exit) * 0.5
    const onLoop = enter * (1 - exit)
    const loopTurn = t * 0.23,
      lc = cos(loopTurn),
      ls = sin(loopTurn)
    const c = colors
    const light = dark ? 1.16 : 1,
      depth = 0.98
    const night = smooth(0.58, 0.95, exit)
    // After a desktop-to-phone resize the original field has twice as many
    // particles. Thin the small spheres gradually instead of respawning them.
    const thin = mobile && count > 1320
    const focus = Math.max(...fieldLight)
    for (let k = 0; k < points.length; k++) {
      const p = points[k],
        i = p.index
      if (thin && night === 1 && i % 2) continue
      const b = clamp(zoom + (p.a - 0.5) * 0.25 * flight)
      const tx = W * p.a
      const ty = H * p.b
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
      const midLight = 0.17 * (0.35 + 0.9 * p.b)
      let opacity = lerp(midLight, 0.33 + 0.6 * p.e, b)
      const edge = Math.max(Math.abs(px / W - 0.5) * 2, Math.abs(py / H - 0.5) * 2)
      opacity = lerp(opacity, (0.12 + 0.68 * p.b) * smooth(0.31, 0.85, edge), flight)
      opacity = lerp(opacity, (dark ? 0.36 : 0.28) + p.e * 0.53, onLoop * (1 - flight))
      if (night > 0) {
        const brightness = field.visible
          ? (0.48 + frontSide * 0.42 + p.e * 0.26) * (1 - focus * 0.45 + 0.65 * fieldLight[p.group])
          : 0
        opacity = lerp(opacity, thin && i % 2 ? 0 : brightness, night)
      }
      opacity = clamp(opacity * light)
      const gold =
        onLoop > 0.36 + p.e * 0.38
          ? ux > 0.04 || (ux > -0.08 && p.star)
          : b > 0.36 + p.a * 0.28
            ? p.star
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
        lerp(0.65 + p.b * 1.13, 0.73 + p.a * 1.06, b) * (mobile ? 0.82 : 1) +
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
    }
    if (flight > 0.09) drawTails()
    if (found) drawGems(found)
  }
  let lastTime = 0
  function draw(p, t, hovered, animate) {
    if (!W || !H) return
    const enter = smooth(0.473, 0.609, p),
      exit = smooth(0.663, 0.859, p),
      flight = sin(pi * enter) + sin(pi * exit)
    const graph = smooth(0.765, 0.862, p)
    const night = smooth(0.709, 0.787, p)
    const ribbon = smooth(0.473, 0.541, p) * (1 - smooth(0.744, 0.834, p))
    const ease = animate ? 1 - Math.exp(-12 * (t - lastTime)) : 1
    lastTime = t
    for (let i = 0; i < 5; i++) fieldLight[i] += (Number(hovered === i) - fieldLight[i]) * ease
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, W, H)
    if (night < 1) background(t, enter, graph, flight)
    if (night > 0) orrery.draw(t, night, graph, fieldLight)
    particles(t, enter, exit, flight)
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
  }
}
