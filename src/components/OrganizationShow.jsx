import '../css/organization-show.css'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Building2 } from 'lucide-react'
import { tr } from '../js/config.mjs'
import {
  domeLines,
  domeShape,
  mountDome,
  mountOrbit,
  orbitLines,
  orbitShape,
  placeOf,
  ringRoster,
  wrap,
} from '../js/dome.mjs'
import { safeLink } from '../js/frontend.mjs'

// The tracking attributes and the destination are the same in every layout.
export function OrganizationLink({ item, kind, children, ...props }) {
  const href = safeLink(item.website)
  const zhihu = item.name === '知乎科学'
  if (!href) return <span {...props}>{children}</span>
  return (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noopener ugc nofollow"
      data-partner-id={zhihu ? 'zhihu' : 'sponsor_' + item.id}
      data-placement-id={'wall_' + kind}
      data-destination-id={zhihu ? 'science' : 'website'}
    >
      {children}
      <ArrowUpRight size={14} aria-hidden />
    </a>
  )
}

export function OrganizationLogo({ item, loading, waiting = false }) {
  const image = safeLink(item.logo_url)
  const [broken, setBroken] = useState(null)
  const [ready, setReady] = useState(null)
  const shown = image && broken !== image
  return (
    <>
      {ready !== image && (
        <Building2 size={30} strokeWidth={1.35} aria-hidden data-waiting={shown || undefined} />
      )}
      {shown && (!waiting || ready === image) && (
        <img
          key={image}
          // A cached logo can be complete before React listens for it.
          ref={(el) => {
            if (el?.complete && el.naturalWidth) setReady(image)
          }}
          src={image}
          alt=""
          loading={loading}
          decoding="async"
          draggable={false}
          data-ready={ready === image || undefined}
          onLoad={() => setReady(image)}
          onError={() => setBroken(image)}
        />
      )}
    </>
  )
}

const Plate = memo(function Plate({ item, kind, waiting, stop }) {
  const linked = !!safeLink(item.website)
  return (
    <OrganizationLink
      item={item}
      kind={kind}
      className="plate"
      tabIndex={stop ? 0 : -1}
      role={linked ? undefined : 'img'}
      aria-label={linked ? undefined : item.name}
    >
      <span className="plate-mark">
        <OrganizationLogo item={item} loading="eager" waiting={waiting} />
      </span>
      <span className="plate-name">{item.name}</span>
    </OrganizationLink>
  )
})

// Tell a display when it is near, on screen, and first properly in view. The
// entrance runs once, so a plate added by a resize later does not repeat it.
function useStage(ref) {
  const [state, setState] = useState({ near: false, visible: false, arrival: undefined })
  useEffect(() => {
    const el = ref.current
    let inView = false,
      entrance
    const patch = (next) =>
      setState((old) => (Object.keys(next).every((k) => old[k] === next[k]) ? old : { ...old, ...next }))
    const check = () => patch({ visible: inView && !document.hidden })
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        near.disconnect()
        patch({ near: true })
      },
      { rootMargin: '500px 0px' },
    )
    const view = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting
        check()
        const enough = entry.intersectionRatio > 0.28 || entry.intersectionRect.height > innerHeight * 0.4
        if (!enough || entrance) return
        patch({ arrival: 'now' })
        entrance = setTimeout(() => patch({ arrival: 'done' }), 2400)
      },
      { threshold: [0, 0.1, 0.2, 0.3] },
    )
    near.observe(el)
    view.observe(el)
    document.addEventListener('visibilitychange', check)
    return () => {
      near.disconnect()
      view.disconnect()
      clearTimeout(entrance)
      document.removeEventListener('visibilitychange', check)
    }
  }, [ref])
  return state
}

const Gauge = () => (
  <span className="show-gauge" aria-hidden>
    <i />
  </span>
)

// Sizes come from the stylesheet. Read them back instead of repeating them.
// Only the height depends on the shape in turn, so it does not build a new one.
function useGauge(stage, shape) {
  const [size, setSize] = useState(null)
  useLayoutEffect(() => {
    const el = stage.current
    const gauge = el.querySelector('.show-gauge')
    let pageWidth
    const measure = () => {
      // The body leaves out the room kept for a scroll bar.
      const width = document.body.clientWidth
      if (width !== pageWidth) {
        pageWidth = width
        el.style.setProperty('--page', width + 'px')
      }
      const next = {
        width: el.clientWidth,
        height: el.clientHeight,
        card: gauge.offsetWidth,
        rise: gauge.offsetHeight,
        mark: gauge.firstChild.offsetHeight,
      }
      setSize((old) => (old && Object.keys(next).every((k) => old[k] === next[k]) ? old : next))
    }
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(document.body)
    sizes.observe(el)
    return () => sizes.disconnect()
  }, [stage])
  const { width, card, rise, mark } = size ?? {}
  const made = useMemo(
    () => (width ? shape({ width, card, rise, mark }) : null),
    [width, card, rise, mark, shape],
  )
  return [made, size]
}

// A turn across one seat only changes the edges and the keyboard stop.
// Keep the entry delay fixed instead of invalidating every label on every step.
const Seat = memo(function Seat({ seat, shape, item, kind, away, waiting, stop }) {
  const late = Math.min(Math.abs(placeOf(seat, shape.seats, 0)), shape.reach)
  return (
    <li className="seat" data-away={away ? '' : undefined} style={{ '--seat': seat, '--late': late }}>
      <Plate item={item} kind={kind} waiting={waiting} stop={stop} />
    </li>
  )
})

const Ring = memo(function Ring({ items, roster, front, shape, latitude, kind, near, stop }) {
  return (
    <ul className="dome-ring" style={{ '--latitude': latitude + 'deg' }}>
      {Array.from({ length: shape.seats }, (_, seat) => {
        const place = placeOf(seat, shape.seats, front)
        const away = Math.abs(place - front)
        const item = items[roster[wrap(place, roster.length)]]
        // Entries behind the reader are not drawn, reachable or announced.
        return (
          <Seat
            key={seat}
            seat={seat}
            shape={shape}
            item={item}
            kind={kind}
            away={away > shape.reach}
            waiting={!near || away > shape.reach + 2}
            stop={stop && !away}
          />
        )
      })}
    </ul>
  )
})

export function Dome({ items, kind, label, paused, control }) {
  const stage = useRef(null)
  const { near, visible, arrival } = useStage(stage)
  const measured = useMemo(() => (size) => domeShape({ ...size, count: items.length }), [items.length])
  const [shape, size] = useGauge(stage, measured)
  const rows = shape?.rows ?? 0
  const rosters = useMemo(
    () => Array.from({ length: rows }, (_, row) => ringRoster(items.length, rows, row)),
    [items.length, rows],
  )
  const [fronts, setFronts] = useState([])
  // One stop for the Tab key. It stays in the row last visited.
  const [visited, setVisited] = useState(1)
  const stop = Math.min(visited, rows - 1)
  const engine = useRef(null)
  const position = useRef(0)
  const focused = useRef(-1)
  const playing = visible && !paused

  useLayoutEffect(() => {
    if (!shape) return
    const dome = mountDome(stage.current, shape, setFronts, position.current)
    engine.current = control.current = dome
    return () => {
      position.current = dome.position()
      dome.destroy()
      engine.current = control.current = null
    }
  }, [shape, control])
  useEffect(() => {
    if (!engine.current) return
    if (visible) engine.current.play(playing)
    else engine.current.freeze()
  }, [visible, playing, shape])

  // Keep the SVG in place for the entrance transition, but defer its paths
  // until the wall approaches the viewport. Seat changes reuse both strings.
  const lines = useMemo(() => {
    if (!near || !shape) return null
    const { meridians, parallels } = domeLines(shape, size.width, size.height)
    return { meridians: meridians.join(''), parallels: parallels.join('') }
  }, [near, shape, size])
  const rowOf = (target) =>
    [...stage.current.querySelectorAll('.dome-ring')].findIndex((ring) => ring.contains(target))
  function focusSeat(row, place) {
    const ring = stage.current.querySelectorAll('.dome-ring')[row]
    setVisited(row)
    ring.children[wrap(place, shape.seats)].querySelector('.plate').focus({ preventScroll: true })
  }
  return (
    <div
      ref={stage}
      className="org-stage dome"
      role="group"
      aria-label={tr(label + '，方向键浏览', label + ', browse with the arrow keys')}
      data-rows={rows || undefined}
      data-arrived={arrival}
      style={
        shape && { '--radius': shape.radius + 'px', '--eye': shape.eye + 'px', '--step': shape.step + 'deg' }
      }
      onPointerMove={(e) => {
        // Reading geometry here during a drag would force synchronous layout.
        if (
          e.pointerType !== 'mouse' ||
          e.buttons ||
          !engine.current ||
          e.currentTarget.hasAttribute('data-dragging')
        )
          return
        const box = e.currentTarget.getBoundingClientRect()
        const x = (e.clientX - box.left) / box.width,
          y = (e.clientY - box.top) / box.height
        engine.current.hold(Math.min(rows - 1, Math.max(0, Math.floor(y * rows))))
        engine.current.lean(x * 2 - 1, y * 2 - 1)
      }}
      onPointerLeave={() => {
        engine.current?.hold(focused.current)
        engine.current?.lean(0, 0)
      }}
      onFocus={(e) => {
        if (!e.target.matches(':focus-visible')) return
        const row = rowOf(e.target)
        focused.current = row
        engine.current?.hold(row)
        engine.current?.centre(row)
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return
        focused.current = -1
        engine.current?.hold(-1)
      }}
      onKeyDown={(e) => {
        const plates = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
        const lines = { ArrowDown: 1, ArrowUp: -1 }[e.key]
        const row = rowOf(e.target)
        if (row < 0 || !(plates || lines) || e.altKey || e.ctrlKey || e.metaKey) return
        const next = row + (lines ?? 0)
        if (next < 0 || next >= rows) return
        e.preventDefault()
        focused.current = next
        engine.current.hold(next)
        focusSeat(next, engine.current.centre(next, plates))
      }}
    >
      <Gauge />
      {shape && (
        <svg className="dome-lines" aria-hidden width={size.width} height={size.height}>
          <path className="dome-meridians" d={lines?.meridians} />
          <path className="dome-parallels" d={lines?.parallels} />
        </svg>
      )}
      {shape && (
        <div className="dome-camera">
          <div className="dome-turn">
            {rosters.map((roster, row) => (
              <Ring
                key={row}
                items={items}
                roster={roster}
                front={fronts[row] ?? 0}
                shape={shape}
                latitude={shape.latitudes[row]}
                kind={kind}
                near={near}
                stop={row === stop}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const orbitSeats = 15
export const Orbit = memo(function Orbit({ items, kind, label, paused, control, onFront }) {
  const count = Math.min(items.length, orbitSeats)
  const stage = useRef(null)
  const { near, visible, arrival } = useStage(stage)
  const measured = useMemo(() => (size) => orbitShape({ ...size, count }), [count])
  const [shape, size] = useGauge(stage, measured)
  const [front, setFront] = useState(0)
  const [held, setHeld] = useState({ pointer: false, focus: false })
  const engine = useRef(null)
  const position = useRef(0)
  const playing = visible && !paused && !held.pointer && !held.focus

  useLayoutEffect(() => {
    if (!shape) return
    // Rebuild on resize at the selected sponsor, never between two seats.
    const orbit = mountOrbit(
      stage.current,
      shape,
      (next) => {
        position.current = next
        setFront(next)
      },
      position.current,
    )
    engine.current = control.current = orbit
    return () => {
      orbit.destroy()
      engine.current = control.current = null
    }
  }, [shape, control])
  useEffect(() => {
    if (!visible) engine.current?.freeze()
  }, [visible, shape])
  useEffect(() => {
    if (!playing || !shape) return
    const timer = setInterval(() => {
      if (!engine.current?.dragging()) engine.current?.by(1)
    }, 2400)
    return () => clearInterval(timer)
  }, [playing, shape, front])
  useEffect(() => onFront(wrap(front, items.length)), [front, items.length])
  const lines = useMemo(() => (near && shape ? orbitLines(shape, size) : null), [near, shape, size])

  return (
    <div
      ref={stage}
      className="org-stage orbit"
      role="group"
      aria-label={tr(label + '，方向键浏览', label + ', browse with the arrow keys')}
      data-arrived={arrival}
      style={shape && { '--radius': shape.radius + 'px', '--tilt': shape.tilt + 'deg' }}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setHeld((old) => ({ ...old, pointer: true }))
      }}
      onPointerLeave={() => setHeld((old) => ({ ...old, pointer: false }))}
      onFocus={(e) => {
        if (e.target.matches(':focus-visible')) setHeld((old) => ({ ...old, focus: true }))
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHeld((old) => ({ ...old, focus: false }))
      }}
      onKeyDown={(e) => {
        const plates = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
        if (!plates || e.altKey || e.ctrlKey || e.metaKey) return
        e.preventDefault()
        engine.current.by(plates)
        stage.current
          .querySelectorAll('.orbit-seat')
          [wrap(front + plates, count)].querySelector('.plate')
          .focus({ preventScroll: true })
      }}
    >
      <Gauge />
      {shape && (
        <svg className="orbit-lines" aria-hidden width={size.width} height={size.height}>
          <path className="orbit-ticks" d={lines?.ticks} />
          <path className="orbit-rings" d={lines?.rings} />
        </svg>
      )}
      {shape && (
        <div className="orbit-camera">
          <div className="orbit-plane">
            <i className="orbit-sun" aria-hidden />
            {Array.from({ length: count }, (_, i) => (
              <i key={i} className="orbit-bead" aria-hidden />
            ))}
            <ul>
              {Array.from({ length: count }, (_, seat) => {
                const place = placeOf(seat, count, front)
                const item = items[wrap(place, items.length)]
                return (
                  <li
                    key={seat}
                    className="orbit-seat"
                    data-front={place === front || undefined}
                    style={{ '--late': Math.abs(place - front) }}
                  >
                    <Plate item={item} kind={kind} waiting={!near} stop={place === front} />
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
})
