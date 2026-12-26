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
  low: { dpr: 1.25, pixels: 1200000, keep: 4, dust: 72, strands: 2 },
}
function smooth(a, b, n) {
  const k = clamp((n - a) / (b - a))
  return k * k * (3 - 2 * k)
}

// Stars gather into the research areas only as the reader leaves the historical chapters.
// Motion is a function of scroll position, so reversing it needs no animation queue.
export function createSky(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const narrow = window.matchMedia('(max-width: 760px)')
  let W = 0,
    H = 0,
    mobile = false,
    dpr = 1,
    clusters = [],
    dots,
    dotCanvas,
    previousModel,
    stillFrame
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
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const layout = W !== width || H !== height || mobile !== narrow.matches
    W = width
    H = height
    if (!W || !H) return
    mobile = narrow.matches
    const style = getComputedStyle(canvas)
    const night = style.colorScheme === 'dark'
    const routes = layout || previousModel !== model
    const rebuild = routes || dark !== night || budget !== budgets[level]
    dark = night
    let repaint = rebuild
    for (const key of ['ink', 'sub', 'metal', 'sea', 'paper']) {
      const rgb = style.getPropertyValue('--star-' + key).trim()
      const color = 'rgb(' + rgb + ')'
      if (colors[key] === color) continue
      if (key === 'sub') dots = undefined
      repaint = true
      colors[key] = color
      translucent[colors[key]] = 'rgb(' + rgb + ' / 0)'
    }
    if (budget !== budgets[level]) {
      budget = budgets[level]
      points = budget === budgets.high ? allPoints : allPoints.filter((p) => p.index % 11 < budget.keep)
      dust = stars.slice(0, budget.dust)
    }
    const scale = Math.min(devicePixelRatio || 1, budget.dpr, Math.sqrt(budget.pixels / (W * H))) * share
    if (!repaint && scale === dpr) return
    stillFrame = undefined
    // Gradients and link positions use CSS pixels; only the backing store and
    // cached grid depend on the current render scale.
    if (layout || scale !== dpr) {
      dots = undefined
      dpr = scale
      if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr)
      if (canvas.height !== Math.round(H * dpr)) canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    if (rebuild) {
      orrery = createOrrery(ctx, W, H, mobile, model, { glow, disk, star, path, dust, dark })
      clusters = orrery.fields
    }
    if (routes) {
      previousModel = model
      for (const link of canvas.parentElement.querySelectorAll('.prelude-field')) {
        const { x, y, r } = clusters[Number(link.dataset.field)]
        link.style.setProperty('--orbit-x', x + 'px')
        link.style.setProperty('--orbit-y', y + 'px')
        link.style.setProperty('--orbit-r', r + 'px')
      }
    }
  }
  // The grid only shows during the early fades. Resizing on a reading plate
  // or the route map should not allocate or repaint this offscreen surface.
  function grid() {
    const el = (dotCanvas ??= document.createElement('canvas'))
    const offset = Math.floor((mobile ? 0 : W * 0.31) * dpr)
    el.width = canvas.width - offset
    el.height = Math.ceil(H * dpr) + 1
    const layer = el.getContext('2d')
    layer.setTransform(dpr, 0, 0, dpr, -offset, 0)
    const step = mobile ? 25 : 33
    layer.fillStyle = colors.sub
    for (let x = (W * 0.5) % step; x < W; x += step) {
      layer.globalAlpha = 0.16 * (mobile ? 1 : smooth(0.31, 0.58, x / W))
      for (let y = (H * 0.5) % step; y < H; y += step) layer.fillRect(x, y, 1, 1)
    }
    return { el, x: offset / dpr, w: el.width / dpr, h: el.height / dpr }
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
  function background(t, f, graph, flight) {
    const c = colors
    glow(W * 0.5, H * 0.5, W * 0.54, c.sea, 0.082 * (graph + flight))
    if (flight < 1) {
      dots ??= grid()
      ctx.globalAlpha = 1 - flight
      ctx.drawImage(dots.el, dots.x, 0, dots.w, dots.h)
    }
    for (let i = 0; i < dust.length; i++) {
      const [x, y, z] = dust[i]
      const mask = lerp(mobile ? smooth(0.41, 0.6, y) : smooth(0.33, 0.68, x), 1, f)
      if (mask < 0.01) continue
      const side = 0.45 + z * 1.1
      if (i % 19 === 0) star(x * W, y * H, 3 + z * 3, i % 2 ? c.metal : c.sea, 0.54 * mask)
      ctx.fillStyle = i % 7 ? c.sea : c.metal
      ctx.globalAlpha = mask * ((dark ? 0.12 : 0.24) + 0.28 * z) * (0.77 + 0.23 * sin(i + z * t))
      ctx.fillRect(x * W + sin(t * 0.2 + i) * 2, y * H, side, side)
    }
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
    ctx.fillStyle = orrery.palette.gem
    for (let k = 0; k < length; k += 4) {
      const x = gems[k],
        y = gems[k + 1],
        side = gems[k + 2] * 1.188
      ctx.globalAlpha = gems[k + 3]
      ctx.fillRect((x + y) * Math.SQRT1_2 - side / 2, (y - x) * Math.SQRT1_2 - side / 2, side, side)
    }
    ctx.restore()
  }
  function particles(exit, flight) {
    let found = 0
    // Consecutive particles often share a colour. Keep their exact draw order
    // and opacity without sending the same string back to Canvas each time.
    let lastColor
    const c = colors
    const { gem, fleck, particle } = orrery.palette
    const light = dark ? 1.16 : 1.28,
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
      const b = clamp(exit + (p.a - 0.5) * 0.25 * flight)
      const tx = W * p.a
      const ty = H * p.b
      const depart = clamp(exit + (p.a - 0.5) * 0.25 * flight * exit)
      const field = clusters[p.group]
      const longitude = p.x * field.spin - p.z * field.turn
      const frontSide = p.x * field.turn + p.z * field.spin
      const mx = field.x + field.r * (longitude * field.ca - p.y * field.sa)
      const my = field.y + field.r * (longitude * field.sa + p.y * field.ca)
      const px = lerp(tx, mx, depart) + flight * depth * W * p.vx * 0.52
      const py = lerp(ty, my, depart) + flight * depth * H * p.vy * 0.78
      if (px < -5 || px > W + 5 || py < -5 || py > H + 5) continue
      const midLight = (dark ? 0.17 : 0.27) * (0.35 + 0.9 * p.b)
      let opacity = lerp(midLight, 0.33 + 0.6 * p.e, b)
      const edge = Math.max(Math.abs(px / W - 0.5) * 2, Math.abs(py / H - 0.5) * 2)
      opacity = lerp(opacity, (0.12 + 0.68 * p.b) * smooth(0.31, 0.85, edge), flight)
      if (night > 0) {
        const brightness = field.visible
          ? (0.48 + frontSide * 0.42 + p.e * 0.26) * (1 - focus * 0.45 + 0.65 * fieldLight[p.group])
          : 0
        opacity = lerp(opacity, thin && i % 2 ? 0 : brightness, night)
      }
      opacity = clamp(opacity * light)
      const gold = b > 0.36 + p.a * 0.28 ? p.star : i % 19 === 0
      const color =
        exit > 0.43 + p.e * 0.21 ? (gold ? gem : p.b > 0.74 ? fleck : particle) : gold ? c.metal : c.sea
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
        if (lastColor !== color) ctx.fillStyle = lastColor = color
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
    // Paused scrolling and layout notifications can request the same frame.
    // Draw the first paused frame so an in-progress hover settles immediately.
    if (!animate && stillFrame && stillFrame.p === p && stillFrame.t === t && stillFrame.hovered === hovered)
      return
    stillFrame = animate ? undefined : { p, t, hovered }
    const exit = smooth(0.8, 0.915, p)
    const flight = sin(pi * exit)
    const graph = smooth(0.808, 0.922, p)
    const night = smooth(0.8, 0.89, p)
    const ease = animate ? 1 - Math.exp(-12 * (t - lastTime)) : 1
    lastTime = t
    for (let i = 0; i < 5; i++) fieldLight[i] += (Number(hovered === i) - fieldLight[i]) * ease
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, W, H)
    if (night < 1) background(t, exit, graph, flight)
    if (night > 0) orrery.draw(t, night, graph, fieldLight)
    particles(exit, flight)
    if (flight > 0.12) {
      ctx.save()
      ctx.translate(W * 0.5, H * 0.5)
      ctx.scale(1, mobile ? 0.86 : 0.4)
      glow(0, 0, W * 0.58, colors.paper, flight * 0.62 * (1 - night))
      ctx.restore()
    }
  }
  return {
    draw,
    resize,
  }
}
