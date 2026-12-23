// Two displays share this geometry. Participants ride on the inside of a
// sphere, sponsors on an orbit seen from outside. The number of seats is fixed;
// the roster moves on through each seat while it is out of sight, so a list of
// any length turns past without repeating anyone on screen.
import { approach, pull } from './frames.mjs'

const { PI, sin, cos, ceil, floor, max, min, round, exp, abs } = Math
const radians = PI / 180
const clamp = (value, low, high) => max(low, min(high, value))
export const wrap = (n, size) => ((n % size) + size) % size

// Which place in the endless roster a seat shows: the one nearest the front.
export const placeOf = (seat, seats, front) => seat + seats * round((front - seat) / seats)

// Share the roster between the rings in turn. Its first entries start in front.
export function ringRoster(count, rows, row) {
  return Array.from({ length: ceil((count - row) / rows) }, (_, i) => row + i * rows)
}

// `rise` is the height of one row, `card` the width of one plate.
export function domeShape({ width, card, rise, count }) {
  const radius = clamp(width * 0.62, 380, 1180)
  const eye = radius * 1.55
  const seats = max(10, floor((2 * PI * radius) / (card * 1.12)))
  const step = 360 / seats
  // Where a point of the inner wall lands on screen, from its longitude.
  const across = (angle) =>
    (radius * sin(angle * radians) * eye) / (eye - radius * (1 - cos(angle * radians)))
  let edge = 0
  while (edge < 80 && across(edge) < width / 2 + card * 0.6) edge++
  const tilt = rise / radius / radians
  // How many seats to each side of the front one can be on screen.
  const reach = min(floor(seats / 2) - 2, ceil(edge / step)) + 1
  // As many rows as the roster fills without showing anyone twice.
  const rows = clamp(floor(count / (2 * reach + 1)), 1, 3)
  return {
    radius,
    eye,
    seats,
    step,
    edge,
    reach,
    rows,
    latitudes: Array.from({ length: rows }, (_, i) => ((rows - 1) / 2 - i) * tilt),
    tilt,
  }
}

// The graticule behind the plates: parallels between the rows and meridians.
export function domeLines({ radius, eye, edge, tilt, rows }, width, height) {
  const at = (longitude, latitude) => {
    const a = longitude * radians,
      b = latitude * radians
    const depth = radius * (1 - cos(a) * cos(b))
    const scale = eye / (eye - depth)
    return [width / 2 + radius * sin(a) * cos(b) * scale, height / 2 - radius * sin(b) * scale]
  }
  const line = (points) =>
    points.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join('')
  const steps = Array.from({ length: 25 }, (_, i) => ((i - 12) / 12) * (edge + 4))
  const top = (rows / 2) * tilt
  const parallels = Array.from({ length: rows + 1 }, (_, i) => line(steps.map((a) => at(a, top - i * tilt))))
  const meridians = []
  for (let a = -70; a <= 70; a += 10) {
    if (abs(a) > edge + 4) continue
    meridians.push(line(Array.from({ length: 9 }, (_, i) => at(a, ((i - 4) / 4) * top))))
  }
  return { parallels, meridians }
}

// Sponsors stand on a circle seen from slightly above. Give each plate room at
// the front, and let the circle leave the screen on a phone.
export function orbitShape({ width, card, count }) {
  const around = (card * count) / (2 * PI)
  return {
    step: 360 / count,
    tilt: width < 640 ? 15 : 11,
    radius: max(card * 1.3, around * 1.05, min(width * 0.37, around * 1.4)),
  }
}

// The same circle on the ground under the plates, with a scale around it.
export function orbitLines({ radius, tilt }, { width, height, mark }) {
  const eye = radius * 3.1,
    slope = tilt * radians,
    ground = mark * 0.62
  const at = (angle, reach) => {
    const x = reach * sin(angle * radians),
      z = reach * cos(angle * radians)
    const scale = eye / (eye - (z * cos(slope) - ground * sin(slope) - radius))
    return (
      (width / 2 + x * scale).toFixed(1) +
      ' ' +
      (height / 2 + (height * 0.02 + ground * cos(slope) + z * sin(slope)) * scale).toFixed(1)
    )
  }
  const circle = (reach) =>
    Array.from({ length: 121 }, (_, i) => (i ? 'L' : 'M') + at(i * 3, reach)).join('') + 'Z'
  return {
    rings: circle(radius) + circle(radius * 1.075),
    ticks: Array.from(
      { length: 120 },
      (_, i) => 'M' + at(i * 3, radius * 1.075) + 'L' + at(i * 3, radius * (i % 5 ? 1.1 : 1.13)),
    ).join(''),
  }
}

// Follow a drag, then hand over its speed. Vertical movement is left to the page.
function follow(stage, { begin, move, end }) {
  let from = null,
    dragging = false,
    moved = false,
    trail = []
  const down = (event) => {
    moved = false
    if (event.button || !event.isPrimary) return
    from = { id: event.pointerId, x: event.clientX, y: event.clientY }
    trail = [[event.timeStamp, event.clientX]]
  }
  const drag = (event) => {
    if (from?.id !== event.pointerId) return
    const dx = event.clientX - from.x
    if (!dragging) {
      if (abs(dx) < 7 || abs(dx) < abs(event.clientY - from.y) * 1.2) return
      dragging = moved = true
      from.x = event.clientX
      stage.dataset.dragging = ''
      try {
        stage.setPointerCapture(event.pointerId)
      } catch {
        // The pointer can be gone already. The next event ends the drag.
      }
      begin()
      return
    }
    trail.push([event.timeStamp, event.clientX])
    while (trail.length > 2 && event.timeStamp - trail[0][0] > 90) trail.shift()
    move(dx)
  }
  const up = (event) => {
    if (from?.id !== event.pointerId) return
    from = null
    if (!dragging) return
    dragging = false
    delete stage.dataset.dragging
    const [time, x] = trail[0]
    const elapsed = event.timeStamp - time
    end(event.type === 'pointerup' && elapsed > 8 ? ((event.clientX - x) / elapsed) * 1000 : 0)
  }
  // Letting go over a link must not open it.
  const click = (event) => {
    if (!moved || !event.detail) return
    moved = false
    event.preventDefault()
    event.stopPropagation()
  }
  const still = (event) => event.preventDefault()
  const signal = new AbortController()
  const on = (type, handler, options) =>
    stage.addEventListener(type, handler, { ...options, signal: signal.signal })
  on('pointerdown', down)
  on('pointermove', drag)
  on('pointerup', up)
  on('pointercancel', up)
  on('click', click, { capture: true })
  on('dragstart', still)
  return () => signal.abort()
}

// Each ring turns by itself on the compositor, so it keeps the full refresh
// rate of the display while the page is busy. The frame loop below only runs
// while something changes: a drag, a step, or rings gathering or losing speed.
export function mountDome(stage, shape, report, resume = 0) {
  const { radius, step } = shape
  const turn = stage.querySelector('.dome-turn')
  const rings = [...stage.querySelectorAll('.dome-ring')]
  const pace = 38 / radius / radians
  const senses = rings.map((_, i) => (i % 2 ? -1 : 1))
  const spins = rings.map((ring, i) => {
    const spin = ring.animate(
      { transform: ['rotateY(0deg)', `rotateY(${senses[i] * 360}deg)`] },
      { duration: (360 / pace) * 1000, iterations: Infinity },
    )
    spin.pause()
    return spin
  })
  const rates = rings.map(() => 0)
  let wanted = rings.map(() => 0)
  let angle = resume * step,
    velocity = 0,
    goal = null,
    grabbed = null,
    frame = 0,
    last = 0,
    interval,
    running = false,
    held = -1
  // The dome leans a little towards the pointer.
  const lean = { x: 0, y: 0, toX: 0, toY: 0 }
  const turned = (i) => (senses[i] * 360 * (spins[i].currentTime ?? 0)) / spins[i].effect.getTiming().duration
  const fronts = () => rings.map((_, i) => round((turned(i) + angle) / step))
  function place() {
    turn.style.transform = `translateZ(${radius}px) rotateX(${lean.y.toFixed(3)}deg) rotateY(${(angle + lean.x).toFixed(4)}deg)`
  }
  function tick(now) {
    const seconds = min(0.05, last ? (now - last) / 1000 : 1 / 120)
    last = now
    let busy = grabbed != null
    rings.forEach((_, i) => {
      if (rates[i] === wanted[i]) return
      rates[i] = approach(rates[i], wanted[i], seconds, 8, 0.01)
      if (rates[i]) {
        spins[i].playbackRate = rates[i]
        if (spins[i].playState !== 'running') spins[i].play()
      } else spins[i].pause()
      busy ||= rates[i] !== wanted[i]
    })
    if (goal != null) {
      ;[angle, velocity] = pull(angle, velocity, goal, seconds)
      if (abs(goal - angle) < 0.004 && abs(velocity) < 0.05) {
        angle = goal
        goal = null
        velocity = 0
      } else busy = true
    } else if (velocity && grabbed == null) {
      angle += velocity * seconds
      velocity *= exp(-seconds * 2.3)
      if (abs(velocity) < 0.6) velocity = 0
      else busy = true
    }
    for (const [at, to] of [
      ['x', 'toX'],
      ['y', 'toY'],
    ]) {
      lean[at] = approach(lean[at], lean[to], seconds, 7, 0.002)
      busy ||= lean[at] !== lean[to]
    }
    place()
    report(fronts())
    frame = busy ? requestAnimationFrame(tick) : 0
    if (!busy) last = 0
  }
  function wake() {
    frame ||= requestAnimationFrame(tick)
  }
  function settle() {
    wanted = rings.map((_, i) => (!running || grabbed != null ? 0 : held < 0 ? 1 : held === i ? 0 : 0.32))
    wake()
  }
  const degrees = (pixels) => pixels / radius / radians
  const release = follow(stage, {
    begin() {
      grabbed = angle
      goal = null
      velocity = 0
      settle()
    },
    move(dx) {
      angle = grabbed - degrees(dx)
      wake()
    },
    end(speed) {
      grabbed = null
      velocity = clamp(-degrees(speed), -260, 260)
      settle()
    },
  })
  place()
  report(fronts())
  return {
    // Turn every ring by a number of plates.
    by(plates) {
      goal = round(((goal ?? angle) + plates * step) / step) * step
      wake()
    },
    // Bring the front plate of one ring exactly to the middle.
    centre(row, plates = 0) {
      // The ring still runs on a little while it loses its own speed.
      const base = turned(row) + (senses[row] * pace * rates[row]) / 8
      goal = (round((base + (goal ?? angle)) / step) + plates) * step - base
      velocity = 0
      wake()
      return round((base + goal) / step)
    },
    play(on) {
      running = on
      clearInterval(interval)
      if (on) interval = setInterval(() => report(fronts()), 600)
      settle()
    },
    // Hold one ring under the pointer or the keyboard. The others slow down.
    hold(row) {
      if (held === row) return
      held = row
      settle()
    },
    lean(x, y) {
      lean.toX = x * -2.2
      lean.toY = y * 1.5
      wake()
    },
    // Off screen there is nothing to ease.
    freeze() {
      running = false
      clearInterval(interval)
      cancelAnimationFrame(frame)
      frame = last = 0
      rates.fill(0)
      wanted = rings.map(() => 0)
      velocity = 0
      if (goal != null) angle = goal
      goal = null
      spins.forEach((spin) => spin.pause())
      place()
    },
    position: () => (angle + turned(0)) / step,
    destroy() {
      release()
      clearInterval(interval)
      cancelAnimationFrame(frame)
      spins.forEach((spin) => spin.cancel())
    },
  }
}

// Sponsors take turns in front. Every seat keeps facing the reader while it
// travels along the circle. Plates in front hide those behind them, so only
// the far side fades, and only names with room to be read are shown.
export function mountOrbit(stage, { step, radius }, report, resume = 0) {
  const seats = [...stage.querySelectorAll('.orbit-seat')]
  const beads = [...stage.querySelectorAll('.orbit-bead')]
  let place = resume,
    grabbed = null,
    frame = 0
  function lay() {
    frame = 0
    seats.forEach((seat, i) => {
      // Never wrapped, or a seat at the back would transition the long way round.
      const angle = (i - place) * step
      const depth = cos(angle * radians)
      seat.style.setProperty('--a', angle.toFixed(3) + 'deg')
      seat.style.opacity = (0.26 + 0.74 * clamp((depth + 0.25) / 0.6, 0, 1)).toFixed(3)
      seat.style.setProperty('--name', clamp((depth - 0.6) / 0.24, 0, 1).toFixed(3))
      seat.style.pointerEvents = depth > 0.2 ? '' : 'none'
    })
    beads.forEach((bead, i) => bead.style.setProperty('--a', ((i + 0.5 - place) * step).toFixed(3) + 'deg'))
  }
  const release = follow(stage, {
    begin() {
      grabbed = place
    },
    move(dx) {
      place = grabbed - dx / (radius * step * radians)
      frame ||= requestAnimationFrame(lay)
      report(round(place))
    },
    end(speed) {
      grabbed = null
      const throwBy = clamp((-speed * 0.22) / (radius * step * radians), -3, 3)
      place = round(place + throwBy)
      lay()
      report(place)
    },
  })
  lay()
  return {
    by(plates) {
      place = round(place) + plates
      lay()
      report(place)
    },
    dragging: () => grabbed != null,
    position: () => place,
    destroy() {
      release()
      cancelAnimationFrame(frame)
    },
  }
}
