// The prelude is a field-level view. Leave individual lemmas to the atlas.
const tau = Math.PI * 2
// Arcs and particle trails need six-digit hex colours for their transparent ends.
// Keep the globe's highlight separate from its stars on the light paper.
const nightSky = {
  sky: ['#10463f', '#062c2a', '#031514'],
  body: ['#277d69', '#0c493f', '#032220', '#196257'],
  jade: '#79f2d1',
  brass: '#ffcf83',
  blue: '#bceffd',
  spark: '#f4ffef',
  edge: '#f4ffef',
  gem: '#ffda9b',
  fleck: '#dafff4',
  particle: '#78eacd',
}
const daySky = {
  sky: ['#fffaf0', '#f3f2e6', '#e3e9dc'],
  body: ['#fffdf4', '#d1e6d4', '#92bda8', '#c1d4b7'],
  jade: '#166448',
  brass: '#945716',
  blue: '#336673',
  spark: '#154537',
  edge: '#fffefa',
  gem: '#97530c',
  fleck: '#153b31',
  particle: '#076048',
}

// Each pair gets one path. Preserve both directions to animate the published feeds.
export function fieldPaths(links) {
  const paths = new Map()
  for (const [from, to] of links) {
    if (from === to) continue
    const a = Math.min(from, to)
    const b = Math.max(from, to)
    const key = a + '-' + b
    if (!paths.has(key)) paths.set(key, { a, b, forward: 0, backward: 0 })
    const path = paths.get(key)
    if (from === a) path.forward++
    else path.backward++
  }
  return Array.from(paths.values())
}

// Both the painted spheres and the HTML links use these coordinates.
export function fieldLayout(w, h, mobile) {
  const short = h < 500
  const upper = mobile ? (short ? 0.26 : 0.245) : short ? 0.345 : 0.325
  const lower = mobile ? 0.73 : 0.72
  const side = mobile ? 0.218 : 0.18
  const radius = Math.min(w * (mobile ? 0.083 : 0.066), h * (mobile ? 0.06 : 0.087))
  const core = Math.min(w * (mobile ? 0.135 : 0.136), h * (mobile ? 0.093 : 0.197))
  return [
    [side, upper, radius, -0.34],
    [0.5, mobile ? 0.48 : 0.492, core, -0.26],
    [1 - side, upper, radius * 0.94, 0.41],
    [side + 0.018, lower, radius * 0.88, 0.26],
    [1 - side - 0.018, lower, radius * 1.04, -0.42],
  ].map(([x, y, r, tilt]) => ({ x: x * w, y: y * h, r, tilt }))
}

export function createOrrery(ctx, w, h, mobile, model, { glow, disk, star, path: stroke, dust, dark }) {
  const palette = dark ? nightSky : daySky
  const { jade, brass, blue, spark, edge, body: sphere } = palette
  const fields = fieldLayout(w, h, mobile)
  const paths = fieldPaths(model?.links ?? [])
  const core = fields[1]
  const sky = ctx.createRadialGradient(core.x, core.y, 0, core.x, core.y, Math.hypot(w, h) * 0.61)
  sky.addColorStop(0, palette.sky[0])
  sky.addColorStop(0.48, palette.sky[1])
  sky.addColorStop(1, palette.sky[2])

  for (const [i, field] of fields.entries()) {
    const { r } = field
    field.visible = model?.count ? Boolean(model.choices[i].route) : field === core
    field.ca = Math.cos(field.tilt)
    field.sa = Math.sin(field.tilt)
    field.spin = 1
    field.turn = 0
    field.accent = [jade, brass, blue, brass, jade][i]
    const body = ctx.createRadialGradient(-0.36 * r, -0.52 * r, 0, -0.18 * r, -0.26 * r, 1.32 * r)
    body.addColorStop(0, sphere[0])
    body.addColorStop(0.46, sphere[1])
    body.addColorStop(0.84, sphere[2])
    body.addColorStop(1, sphere[3])
    field.body = body
  }

  // The arcs leave the captions clear. Side-to-side paths are secondary until
  // the visitor focuses a field, avoiding a web of lines across the centre.
  for (const path of paths) {
    const a = fields[path.a],
      b = fields[path.b]
    const across = Math.abs(a.x - b.x) > 0.45 * w
    const sameSide = Math.abs(a.x - b.x) < 0.1 * w
    const below = (a.y + b.y) / 2 > h * 0.53
    path.radial = a === core || b === core
    path.cx = (a.x + b.x) / 2 + (sameSide ? (a.x < core.x ? -1 : 1) * w * 0.235 : 0)
    path.cy = (a.y + b.y) / 2 + (sameSide ? 0 : (below ? 1 : -1) * h * (across ? 0.32 : 0.18))
    path.width = 0.6 + Math.min(0.8, Math.log1p(path.forward + path.backward) * 0.18)
  }

  function stream(path, t, light, alpha, focus) {
    const { a, b, cx, cy, radial } = path
    const src = fields[a],
      dst = fields[b]
    const lit = Math.max(light[a], light[b])
    const opacity = alpha * ((radial ? 0.55 : 0.13) * (1 - focus * 0.81) + lit * 0.83)
    const ink = lit > 0.2 ? brass : jade
    ctx.beginPath()
    ctx.moveTo(src.x, src.y)
    ctx.quadraticCurveTo(cx, cy, dst.x, dst.y)
    stroke(ink, path.width, opacity)
    if (!radial && lit < 0.01) return
    const phase = (t * (0.107 + 0.009 * b) + a * 0.43 + b * 0.17) % 1
    for (let d = 0; d < 2; d++) {
      if (!(d ? path.backward : path.forward)) continue
      const u = d ? 1 - ((phase + 0.37) % 1) : phase
      const v = 1 - u
      const x = v * v * src.x + 2 * u * v * cx + u * u * dst.x
      const y = v * v * src.y + 2 * u * v * cy + u * u * dst.y
      const tail = (d ? -1 : 1) * 0.09
      const x0 = x - tail * (v * (cx - src.x) + u * (dst.x - cx))
      const y0 = y - tail * (v * (cy - src.y) + u * (dst.y - cy))
      const trail = ctx.createLinearGradient(x0, y0, x, y)
      trail.addColorStop(0, ink + '00')
      trail.addColorStop(1, ink)
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x, y)
      stroke(trail, 1.9, opacity * 1.75)
      glow(x, y, 12, ink, opacity * 0.75)
      disk(x, y, 1.9, spark, opacity * 1.8)
    }
  }

  function planet(field, i, t, alpha, lit) {
    const { x, y, r, tilt, accent } = field
    const major = field === core
    const theta = t * (major ? 0.073 : 0.12) + i * 1.4
    field.spin = Math.cos(theta)
    field.turn = Math.sin(theta)
    ctx.save()
    ctx.translate(x, y)
    glow(0, 0, r * 1.98, jade, (0.17 + 0.24 * lit) * alpha)
    ctx.rotate(tilt)
    const rx = r * (major ? 1.48 : 1.43),
      ry = r * 0.345
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, tau)
    stroke(accent, 1, 0.46 * alpha)
    disk(0, 0, r, field.body, alpha)
    // A tilted wire sphere rotating with the particle shell.
    ctx.beginPath()
    for (let k = 1; k < 10; k++) {
      const y1 = (k / 5 - 1) * r
      const half = Math.sqrt(r * r - y1 * y1)
      ctx.moveTo(-half, y1)
      ctx.lineTo(half, y1)
    }
    for (let k = 0; k < 8; k++) {
      const width = Math.abs(Math.cos(theta + (k * Math.PI) / 8)) * r
      ctx.moveTo(width, 0)
      ctx.ellipse(0, 0, width, r, 0, 0, tau)
    }
    stroke(jade, 0.65, alpha * (0.27 + 0.16 * lit))
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, tau)
    stroke(jade, 1.2, alpha * (0.48 + 0.44 * lit))
    ctx.beginPath()
    ctx.arc(0, 0, r, Math.PI * 1.02, Math.PI * 1.68)
    stroke(edge, 1.35, alpha * 0.8)
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI)
    stroke(accent, 1.35, alpha * 0.91)
    const orbit = t * (major ? 0.3 : 0.41) + i * 1.8
    if (Math.sin(orbit) > 0 || Math.abs(Math.cos(orbit)) * rx > r) {
      star(rx * Math.cos(orbit), ry * Math.sin(orbit), major ? 8 : 5, accent, alpha)
    }
    if (major || lit > 0.01) {
      const strength = alpha * (major ? 0.51 + 0.4 * lit : lit * 0.8)
      const rim = r * (1.13 + lit * 0.045)
      ctx.rotate(t * 0.025)
      ctx.beginPath()
      const ticks = major && !mobile ? 120 : 48
      for (let k = 0; k < ticks; k++) {
        const u = (tau * k) / ticks
        const end = rim + (k % 6 === 0 ? 6 : 2)
        ctx.moveTo(Math.cos(u) * rim, Math.sin(u) * rim)
        ctx.lineTo(Math.cos(u) * end, Math.sin(u) * end)
      }
      stroke(accent, 1, strength)
    }
    ctx.restore()
  }

  function draw(t, night, alpha, light) {
    ctx.globalAlpha = night
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    let lastColor
    for (const [u, v, s] of dust) {
      ctx.globalAlpha = night * ((dark ? 0.15 : 0.31) + 0.53 * s) * (0.78 + 0.22 * Math.sin(u * 132 + t))
      const color = s > 0.85 ? brass : spark
      if (color !== lastColor) ctx.fillStyle = lastColor = color
      ctx.fillRect(u * w, v * h, 0.65 + s, 0.65 + s)
    }
    if (alpha <= 0) return
    const focus = Math.max(...light)
    for (const path of paths) stream(path, t, light, alpha, focus)
    for (const [i, field] of fields.entries()) {
      if (field.visible) planet(field, i, t, alpha, light[i])
    }
  }
  return { fields, draw, palette }
}
