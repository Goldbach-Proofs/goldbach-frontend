import '../css/lemma-atlas.css'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  ArrowRight,
  MousePointerClick,
  GitFork,
  ChevronsRight,
  ChevronUp,
  ChevronDown,
  Crosshair,
  Expand,
  Minus,
  MoonStar,
  Sun,
  Plus,
  Scan,
  Shrink,
  Target,
  Waypoints,
  X,
} from 'lucide-react'
import { lang, locale, topic, tr } from '../js/config.mjs'
import { AtlasVersionError, loadAtlas } from '../js/atlas-data.mjs'
import { AtlasDeltaError, atlasDescriptor } from '../js/atlas-cdn.mjs'
import {
  atlasGraph,
  atlasLayout,
  searchAtlas,
  sectorRim,
  sectorTally,
  traceAtlas,
} from '../js/atlas-layout.mjs'
import { fitFocus, maxZoom } from '../js/atlas-camera.mjs'
import { mountAtlas } from '../js/atlas-canvas.mjs'
import { localize } from '../js/overview.mjs'
import { swap } from '../features/desks/feedback'
import { arrive, place, retire, useFarewell, useLinger } from '../features/desks/presence'
import { usePlotSize } from './RouteGraph'
import { MapFlow } from './MapFlow'
import { Formula } from './Common'

const fmt = new Intl.NumberFormat(locale).format
const labels = {
  proved: tr('已通过', 'Proved'),
  rest: tr('未通过', 'Not proved'),
  external: tr('外部引用', 'External'),
}
const clean = (text) => text.replace(/^【难度[：:][^】]+】|^\[Difficulty:[^\]]+\]/, '').trim()
function caption(n, field) {
  if (n.state === 'external') return labels.external
  if (topic || !field || field === n.routeTitle) return n.routeTitle
  return [field, n.routeTitle].filter(Boolean).join(' · ')
}

function groupCaption(names, route, count = route.items.length) {
  return [names[route.field], route.title, tr(fmt(count) + ' 条引理', fmt(count) + ' lemmas')].join(' · ')
}

const retreat = 320

// The pinned panel takes over the preview it was opened from, or grows out of
// the point on the map. Closing it leads back to that point.
function useDetailMotion(node, { origin, where, motion, compact }) {
  const panel = useRef(null)
  const sheet = useRef(null)
  const last = useRef(null)
  const parts = (el) => {
    const [summary, info, actions] = el.children
    return [summary, ...info.children, actions]
  }
  const aim = (el) => {
    const [x, y] = where(node)
    el.style.setProperty('--from-x', Math.round(x - el.offsetLeft - el.offsetWidth / 2) + 'px')
    el.style.setProperty('--from-y', Math.round(y - el.offsetTop - el.offsetHeight / 2) + 'px')
  }
  useLayoutEffect(() => {
    const el = panel.current
    const from = origin.current
    origin.current = null
    if (motion && from && !compact) {
      el.dataset.open = ''
      const height = el.parentNode.clientHeight
      const easing = 'cubic-bezier(.3,.7,.1,1)'
      el.animate(
        {
          top: [from.top + 'px', '0px'],
          bottom: [height - from.top - from.height + 'px', '0px'],
          width: [from.width + 'px', el.offsetWidth + 'px'],
        },
        { duration: 460, easing },
      )
      retire(from.card, el, { y: 0 })
      arrive(parts(sheet.current), { y: 12, delay: 90 })
    } else {
      if (motion) {
        place(el, () => aim(el))
        arrive(parts(sheet.current), { y: 12, delay: compact ? 40 : 80 })
      }
      el.dataset.open = ''
    }
  }, [])
  // Another lemma slides in from the side its dependency points to.
  useLayoutEffect(() => {
    const old = last.current
    last.current = { node, sheet: sheet.current }
    if (!old || old.node === node || !motion) return
    const x = node.output.includes(old.node) ? -26 : node.input.includes(old.node) ? 26 : 0
    retire(old.sheet, panel.current, { x: -x, y: 0, duration: 170 })
    arrive(parts(sheet.current), { x, y: x ? 0 : 10, delay: 50 })
  }, [node])
  useFarewell(panel, (el) => {
    if (!motion) return
    aim(el)
    void el.offsetWidth
    delete el.dataset.open
    // The transition in the stylesheet does the work. This only keeps time.
    return el.animate(null, { duration: retreat })
  })
  return [panel, sheet]
}

function Detail({ focus, field, deep, toggle, openGap, close, pick, compact, short, origin, where, motion }) {
  const { node } = focus
  const [open, setOpen] = useState(null)
  const expanded = open === node.id
  const info = useRef(null)
  const [panel, sheet] = useDetailMotion(node, { origin, where, motion, compact })
  function collapse() {
    setOpen(null)
    if (compact) info.current.scrollTop = 0
  }
  return (
    <aside
      ref={panel}
      className="atlas-detail"
      data-expanded={compact && expanded}
      aria-label={tr('选中的引理', 'Pinned lemma')}
    >
      <div className="atlas-sheet" key={node.id} ref={sheet}>
        <div className="atlas-summary">
          <span data-status={node.state}>{labels[node.state]}</span>
          <strong title={caption(node, field)}>{caption(node, field)}</strong>
          {compact && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={
                expanded
                  ? tr('收起引理面板', 'Collapse lemma panel')
                  : tr('展开引理面板', 'Expand lemma panel')
              }
              onClick={() => (expanded ? collapse() : setOpen(node.id))}
            >
              {expanded ? <ChevronDown size={19} /> : <ChevronUp size={19} />}
            </button>
          )}
          <button type="button" aria-label={tr('关闭引理', 'Close lemma')} onClick={close}>
            <X size={17} />
          </button>
        </div>
        <div className="atlas-info" ref={info}>
          {!compact && !short && <code>{node.id}</code>}
          {node.state === 'external' ? (
            <p>
              {tr(
                '其他题库中的前提，未计入本页引理总数。',
                'Referenced outside this catalogue. Excluded from the lemma total.',
              )}
            </p>
          ) : (
            <Formula as="p">{node.text}</Formula>
          )}
          {node.linked ? (
            <PathDiagram trace={focus} />
          ) : (
            <div className="atlas-no-path">{tr('暂无依赖记录', 'No recorded dependencies')}</div>
          )}
          {(compact || short) && <code>{node.id}</code>}
          <Origin node={node} pick={pick} />
          {[
            ['input', tr('依赖的前提', 'Prerequisites')],
            ['output', tr('使用它的引理', 'Used by')],
          ].map(
            ([key, title]) =>
              !!node[key].length && (
                <div className={'atlas-relations ' + key} key={key}>
                  <h4>
                    {title} <b>{node[key].length}</b>
                  </h4>
                  {node[key].map((n) => (
                    <button type="button" key={n.id} title={n.id} onClick={() => pick(n)}>
                      <span>{clean(n.text || n.id)}</span>
                      <ChevronsRight size={14} />
                    </button>
                  ))}
                </div>
              ),
          )}
        </div>
        <div className="atlas-actions">
          {!!(node.input.length + node.output.length) && (
            <button
              type="button"
              aria-pressed={deep}
              onClick={() => {
                collapse()
                toggle()
              }}
            >
              <Waypoints size={15} />
              {deep ? tr('直接关联', 'Direct links') : tr('追踪整条链', 'Trace chain')}
            </button>
          )}
          {node.state !== 'external' && (
            <button
              type="button"
              data-pin-id={node.id}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true })
                openGap(node.id)
              }}
            >
              {tr('查看详情', 'View details')} <ArrowUpRight size={16} />
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}

function Matches({ matches, pick, clear, fresh, motion }) {
  const [limit, setLimit] = useState(10)
  const list = useRef(null)
  // Only the first list opens. The next ones replace it while typing goes on.
  useLayoutEffect(() => {
    if (fresh && motion)
      list.current.animate(
        { opacity: [0, 1], translate: ['0 -10px', '0 0'], scale: [0.97, 1] },
        { duration: 260, easing: 'cubic-bezier(.2,.75,.25,1)' },
      )
  }, [])
  useFarewell(list, (el) => {
    if (!motion || el.parentNode.querySelectorAll('.atlas-matches').length > 1) return
    return el.animate(
      { opacity: [1, 0], translate: ['0 0', '0 -8px'], scale: [1, 0.98] },
      { duration: 160, easing: 'ease-in', fill: 'forwards' },
    )
  })
  const items = []
  for (const node of matches) {
    if (items.length >= limit) break
    items.push(node)
  }
  return (
    <div ref={list} className="atlas-matches" role="region" aria-label={tr('引理搜索结果', 'Lemma results')}>
      <div className="atlas-results-head">
        <span role="status">
          {tr('匹配引理与引用', 'Matching lemmas and references')} · {fmt(matches.size)}
        </span>
        <button type="button" aria-label={tr('关闭搜索结果', 'Close results')} onClick={clear}>
          <X size={18} />
        </button>
      </div>
      {items.map((n) => (
        <button key={n.id} type="button" data-lemma-id={n.id} onClick={() => pick(n)}>
          <span data-status={n.state}>{n.id}</span>
          {n.text !== n.id && <strong>{clean(n.text)}</strong>}
        </button>
      ))}
      {items.length < matches.size && (
        <button type="button" onClick={() => setLimit(limit + 30)}>
          {tr('显示更多', 'Show more')}
        </button>
      )}
      {!items.length && (
        <button type="button" onClick={clear}>
          {tr('清空搜索', 'Clear search')}
        </button>
      )}
    </div>
  )
}

// The main plot keeps its spatial layout. This small, layered view
// separates neighbours that project to the same few pixels or fall off screen.
function FlowSide({ depths, upstream, showFlow }) {
  const layers = []
  const points = new Map()
  for (const [n, depth] of depths) {
    layers[depth] ??= []
    layers[depth].push(n)
  }
  const span = layers.length - 1
  if (!span) return null
  const links = [],
    dots = []
  const sign = upstream ? -1 : 1
  for (const [depth, items] of layers.entries()) {
    const x = Math.round(155 + (sign * depth * 142) / span)
    const spacing = Math.min(28, 68 / Math.max(1, items.length - 1))
    for (const [index, n] of items.entries()) {
      const y = Math.round(44 + (index - (items.length - 1) / 2) * spacing)
      points.set(n, [x, y])
      if (depth) dots.push(`M${x} ${y}h.01`)
    }
  }
  for (const [n, at] of points) {
    for (const next of n.output) {
      if (!points.has(next)) continue
      const [x, y] = at,
        [u, v] = points.get(next)
      const m = (x + u) / 2
      links.push(`M${x} ${y}C${m} ${y} ${m} ${v} ${u} ${v}`)
    }
  }
  const lines = links.join('')
  return (
    <g className={upstream ? 'atlas-up' : 'atlas-down'} fill="none" stroke="currentColor">
      <path d={lines} opacity={links.length > 90 ? 0.31 : 0.68} strokeWidth={links.length > 90 ? 0.8 : 1.3} />
      {showFlow && links.length <= 90 && <MapFlow d={lines} x2={310} />}
      <path
        d={dots.join('')}
        strokeWidth={Math.max(3, Math.min(7, 104 / Math.max(...layers.map((l) => l.length))))}
        strokeLinecap="round"
      />
    </g>
  )
}

const PathDiagram = memo(function PathDiagram({ trace, showFlow = false }) {
  const up = trace.before.size - 1,
    down = trace.after.size - 1
  return (
    <div className="atlas-flow">
      <div className="atlas-flow-head">
        <span className="atlas-up">
          {tr('上游前提', 'Upstream')} <b>{fmt(up)}</b>
        </span>
        <ArrowRight size={14} style={{ visibility: up ? 'visible' : 'hidden' }} />
        <span>{tr('当前引理', 'Current')}</span>
        <ArrowRight size={14} style={{ visibility: down ? 'visible' : 'hidden' }} />
        <span className="atlas-down">
          {tr('下游引用', 'Downstream')} <b>{fmt(down)}</b>
        </span>
      </div>
      <svg viewBox="0 0 310 88" aria-hidden="true">
        <FlowSide depths={trace.before} upstream showFlow={showFlow} />
        <FlowSide depths={trace.after} showFlow={showFlow} />
        <circle cx="155" cy="44" r="10" fill="var(--atlas-surface)" stroke="var(--atlas-focus)" />
        <circle cx="155" cy="44" r="5" fill="var(--atlas-focus)" className="atlas-core" />
      </svg>
    </div>
  )
})

function Origin({ node, pick }) {
  if (!node.origin && !node.cuts?.length) return null
  const from = node.origin
  const text = from
    ? clean(from.text || from.id)
    : tr(`由此拆出 ${node.cuts.length} 条引理`, `${node.cuts.length} derived lemmas`)
  return (
    <div className="atlas-origin">
      <b>{tr('拆题关系', 'Decomposition')}</b>
      {from && pick ? (
        <button type="button" onClick={() => pick(from)}>
          {tr('查看原命题', 'See original')} <ArrowUpRight size={13} />
        </button>
      ) : (
        <span>
          {from && tr('来自 ', 'From ')}
          {text}
        </span>
      )}
    </div>
  )
}

const HoverCard = memo(function HoverCard({ hover, field, short, ref }) {
  const { node } = hover
  return (
    <div className="atlas-card" data-short={short} ref={ref}>
      <div className="atlas-tooltip-tag">
        <span data-status={node.state}>{labels[node.state]}</span>
        <strong>{caption(node, field)}</strong>
      </div>
      <p>{clean(node.text || node.id)}</p>
      {node.linked ? <PathDiagram trace={hover} showFlow /> : null}
      {node.linked ? (
        <div className="atlas-direct">
          <span className="atlas-up">
            {tr('直接前提', 'Direct inputs')} {node.input.length}
          </span>
          <span className="atlas-down">
            {tr('直接引用', 'Direct uses')} {node.output.length}
          </span>
        </div>
      ) : (
        <div className="atlas-no-path">{tr('暂无依赖记录', 'No recorded dependencies')}</div>
      )}
      <Origin node={node} />
      <div className="atlas-hover-hint">
        <MousePointerClick size={14} />
        {tr('单击固定，查看引理详情', 'Click to pin and inspect')}
      </div>
    </div>
  )
})

// One panel per side of the map. It opens out of a point, stays open while the
// pointer moves on to other points, and returns to the last one.
function HoverPanel({ side, docked, hover, names, short, motion, taken }) {
  const shown = useLinger(hover, motion && !taken ? retreat : 0)
  const callout = useRef(null)
  const card = useRef(null)
  const last = useRef({})
  const id = shown?.node.id
  const open = !!hover
  useLayoutEffect(() => {
    const el = callout.current
    if (!el) {
      last.current = {}
      return
    }
    const [x, y] = shown.point
    const panel = el.lastElementChild
    let height
    const aim = () => {
      const { offsetLeft: left, offsetTop: top, offsetWidth: width } = panel
      height = panel.offsetHeight
      const set = (name, value) => el.style.setProperty(name, value)
      set('--from-x', Math.round(x - left - width / 2) + 'px')
      set('--from-y', Math.round(y - top - height / 2) + 'px')
      // The line to the point ends at the edge of the panel and at the ring.
      const sign = side === 'right' ? 1 : -1
      const edge = side === 'right' ? left : left + width
      const level = Math.max(top + 26, Math.min(top + height - 26, y))
      set('--dot-x', x + 'px')
      set('--dot-y', y + 'px')
      set('--edge-x', edge + 'px')
      set('--edge-y', level + 'px')
      set('--angle', Math.atan2(sign * (level - y), sign * (edge - x)) + 'rad')
      set('--reach', Math.max(0, Math.hypot(edge - x, level - y) - 20) / 100)
    }
    if (last.current.card) aim()
    else place(el, aim)
    if (!open) {
      delete el.dataset.open
      return
    }
    const before = last.current
    const first = !before.card
    el.dataset.open = ''
    if (motion && before.card !== card.current) {
      const parts = [...card.current.children]
      if (first) arrive(parts, { y: 8, delay: 60 })
      else {
        const down = y >= before.y ? 1 : -1
        retire(before.card, card.current.parentNode, { y: -9 * down, duration: 120 })
        arrive(parts, { y: 12 * down, delay: 70 })
      }
      // Stretch the plate only. The text keeps its size.
      const progress = before.stretch?.effect.getComputedTiming().progress
      const from = progress == null ? before.height : before.from + (before.height - before.from) * progress
      if (!first && from !== height) {
        const stretch = panel.firstElementChild.animate(
          { transform: [`scaleY(${from / height})`, 'none'] },
          { duration: 320, easing: 'cubic-bezier(.2,.75,.25,1)' },
        )
        last.current = { stretch, from }
      }
    }
    last.current = { ...last.current, card: card.current, height, y }
  }, [id, open, side, docked, short, shown?.point[0], shown?.point[1]])
  if (!shown) return null
  return (
    <div className="atlas-callout" ref={callout} data-side={side} data-dock={docked ? side : undefined}>
      {!docked && <i className="atlas-tether" aria-hidden />}
      <div
        className="atlas-tooltip"
        role="tooltip"
        data-hover-id={id}
        data-upstream={shown.before.size - 1}
        data-downstream={shown.after.size - 1}
        data-side={side}
        data-dock={docked ? side : undefined}
        data-short={short}
      >
        <i className="atlas-plate" aria-hidden />
        <div className="atlas-cards">
          <HoverCard key={id} ref={card} hover={shown} field={names[shown.node.field]} short={short} />
        </div>
      </div>
    </div>
  )
}

const Hover = memo(function Hover({ hover, names, width, height, motion, taken }) {
  const ring = useLinger(hover, motion ? retreat : 0)
  const docked = width < 720
  const at = hover && (docked ? (hover.point[1] < height / 2 ? 'bottom' : 'top') : hover.panel)
  return (
    <>
      {ring && (
        <i
          className="atlas-ring"
          data-open={!!hover || undefined}
          style={{ '--x': ring.point[0] + 'px', '--y': ring.point[1] + 'px' }}
        />
      )}
      {(docked ? ['top', 'bottom'] : ['left', 'right']).map((side) => (
        <HoverPanel
          key={side}
          side={side}
          docked={docked}
          hover={at === side ? hover : null}
          names={names}
          short={height < 385}
          motion={motion}
          taken={taken && side === 'right'}
        />
      ))}
    </>
  )
})

// The names of the areas belong to the overview. They fade with it, unless a
// preview has already hidden them.
function Fields({ motion, hidden, children }) {
  const names = useRef(null)
  useFarewell(
    names,
    (el) =>
      motion &&
      !hidden &&
      el.animate({ opacity: [1, 0] }, { duration: 170, easing: 'ease-in', fill: 'forwards' }),
  )
  return (
    <div className="atlas-fields" ref={names}>
      {children}
    </div>
  )
}

// Stroke only the verified portion. Movement never alters hit testing or
// forces an extra paint of the catalogue.
function FieldSweep({ sector, restricted }) {
  const { fraction } = sectorTally(sector, restricted)
  if (!fraction) return null
  const { x, y, radius } = sector
  return (
    <svg className="atlas-sweep" aria-hidden="true">
      <circle
        cx={x}
        cy={y}
        r={sectorRim(radius)}
        transform={'rotate(-90 ' + x + ' ' + y + ')'}
        pathLength="1"
        strokeDasharray="1 1"
        strokeDashoffset={1 - fraction}
      />
    </svg>
  )
}

function fieldSummary(s, restricted) {
  const { total, proved, fraction } = sectorTally(s, restricted)
  if (fraction === null)
    return s.field === 'external' ? labels.external + ' · ' + fmt(total) : tr('暂无引理', 'No lemmas')
  return labels.proved + ' ' + fmt(proved) + ' / ' + fmt(total) + ' · ' + (fraction * 100).toFixed(1) + '%'
}

function siteNight() {
  const { theme } = document.documentElement.dataset
  return theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}

// The map can temporarily use a different backdrop. A real site colour
// change (including one from the OS) takes precedence over that choice.
function useMapNight() {
  const [night, setNight] = useState(siteNight)
  useLayoutEffect(() => {
    let previous = siteNight()
    const observer = new MutationObserver(() => {
      const next = siteNight()
      if (previous === next) return
      previous = next
      setNight(next)
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  return [night, setNight]
}

const AtlasPlot = memo(function AtlasPlot({
  graph,
  programs,
  query,
  setQuery,
  full,
  setFull,
  motion,
  level,
  openGap,
  updating,
}) {
  const [plot, width, height] = usePlotSize([0, 0])
  const picture = useRef(null)
  const canvas = useRef(null)
  const trails = useRef(null)
  const sparks = useRef(null)
  const preview = useRef(null)
  const lens = useRef(null)
  const veil = useRef(null)
  const cursor = useRef(null)
  const origin = useRef(null)
  const engine = useRef(null)
  const savedCamera = useRef(null)
  const [edges, setEdges] = useState(true)
  const [night, setNight] = useMapNight()
  const changeSky = night
    ? tr('切换到浅色图底', 'Switch to light map')
    : tr('切换到星空图底', 'Switch to night map')
  const [scale, setScale] = useState(1)
  const [linkedOnly, setLinkedOnly] = useState(false)
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState(null)
  const [deep, setDeep] = useState(false)
  const [hover, setHover] = useState(null)
  const [badges, setBadges] = useState([])
  const [route, setRoute] = useState(null)
  const [field, setField] = useState(null)
  const layout = useMemo(() => (width ? atlasLayout(graph, width, height) : null), [graph, width, height])
  // Use the same comparison key as searchAtlas. Keep the raw query for the input and result list.
  const searchKey = query.trim().toLowerCase()
  const searching = !!searchKey
  const searched = useRef(false)
  useEffect(() => {
    searched.current = searching
  }, [searching])
  const restricted = linkedOnly && !searching
  const counts = restricted ? graph.connected : graph
  const status = searching ? 'all' : filter
  const matches = useMemo(
    () => searchAtlas(graph, searchKey, status, restricted),
    [graph, searchKey, status, restricted],
  )
  // A withdrawn selection should not reappear if the ID is later republished.
  if (selected && !graph.byId.has(selected)) {
    setSelected(null)
    setDeep(false)
  }
  const current = searching ? null : graph.byId.get(selected)
  const focus = useMemo(() => traceAtlas(current, deep), [current, deep])
  const fit = useMemo(() => fitFocus(layout, focus), [layout, focus])
  const minScale = fit ? +fit.min.toFixed(3) : 1
  const highlight = scale === 1 && !current && !searching ? field : null
  const activeSector = highlight && layout?.sectors.find((s) => s.field === highlight)
  const view = useMemo(
    () => ({
      matches,
      focus,
      fit,
      edges,
      deep,
      night,
      motion,
      level,
      full,
      searching,
      highlight,
      linkedOnly: restricted,
    }),
    [matches, focus, fit, edges, deep, night, motion, level, full, searching, highlight, restricted],
  )
  const pick = (n, expand = false) => {
    // An open preview on the same side turns into the pinned panel.
    const panel = plot.current.querySelector('.atlas-callout[data-open][data-side=right] > .atlas-tooltip')
    origin.current =
      panel?.dataset.hoverId === n.id
        ? {
            card: panel.querySelector('.atlas-card:not(.is-leaving)'),
            top: panel.offsetTop,
            height: panel.offsetHeight,
            width: panel.offsetWidth,
          }
        : null
    setQuery('')
    setHover(null)
    setEdges(true)
    setDeep(expand)
    setFilter('all')
    if (!n.linked) setLinkedOnly(false)
    setSelected(n.id)
  }
  const dismiss = () => {
    setSelected(null)
    setHover(null)
    setQuery('')
    setDeep(false)
    setFilter('all')
    engine.current?.reset()
  }
  const clear = () => {
    dismiss()
    setLinkedOnly(false)
  }

  useLayoutEffect(() => {
    if (!layout) return
    setHover(null)
    setRoute(null)
    const scene = mountAtlas(
      {
        picture: picture.current,
        canvas: canvas.current,
        trails: trails.current,
        particles: sparks.current,
        preview: preview.current,
        lens: lens.current,
        veil: veil.current,
        cursor: cursor.current,
      },
      layout,
      view,
      {
        hover: setHover,
        badges: setBadges,
        route: setRoute,
        scale: setScale,
        pick: (n) => pick(n, true),
        clear: dismiss,
      },
      savedCamera.current,
    )
    engine.current = scene
    return () => {
      savedCamera.current = scene.snapshot()
      scene.destroy()
      engine.current = null
    }
  }, [layout])
  useLayoutEffect(() => {
    const container = plot.current
    const pulse = (event) => engine.current?.pulse(event.target.dataset.pinId)
    container.addEventListener('goldbach:detail-return', pulse)
    return () => container.removeEventListener('goldbach:detail-return', pulse)
  }, [plot])
  useLayoutEffect(() => {
    engine.current?.update(view)
  }, [view, layout])
  useLayoutEffect(() => {
    if (layout?.compact && focus && !full) {
      // Keep the panel reachable after picking a dot near the top of a short phone.
      plot.current.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }
  }, [focus?.node.id, layout?.compact, full])
  useEffect(() => {
    const escape = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return
      if (query || selected) dismiss()
      else if (full) setFull(false)
      else if (scale !== 1 || filter !== 'all' || linkedOnly) clear()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [full, query, selected, filter, scale, linkedOnly])
  const names = useMemo(
    () =>
      topic
        ? { correlation: tr('全部引理', 'All lemmas'), external: labels.external }
        : {
            ...Object.fromEntries(programs),
            other: tr('其他方向', 'Other areas'),
            external: labels.external,
          },
    [programs],
  )
  // Moving between dots changes the preview, while the overview labels stay put.
  const fieldButtons = useMemo(() => {
    if (!layout) return null
    const { width } = layout
    const shortNames = { ...names }
    if (width < 305) shortNames.external = tr('外部', 'Ext.')
    else if (width < 390 && lang === 'en') shortNames.external = 'Ext.'
    if (!topic) {
      if (width < 920) shortNames.grh = tr(width < 355 ? '黎曼' : '黎曼与素数', 'GRH')
      if (width < 500) shortNames.correlation = tr('二元加法', 'Additive')
      if (lang === 'en' && width < 650) {
        shortNames.foundation = 'Primes'
        shortNames.exceptions = 'Exceptions'
      }
    }
    return layout.sectors.map((s) => {
      const summary = fieldSummary(s, restricted)
      return (
        <button
          className="atlas-field"
          type="button"
          key={s.field}
          data-sector={s.field}
          style={s.label}
          data-lit={highlight === s.field || undefined}
          title={names[s.field] + ' · ' + summary}
          aria-description={summary}
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') setField(s.field)
          }}
          onPointerLeave={() => setField(null)}
          onFocus={() => setField(s.field)}
          onBlur={() => setField(null)}
          onClick={() => {
            setHover(null)
            setField(null)
            engine.current.field(s)
          }}
        >
          <strong>{shortNames[s.field]}</strong>
          <span>{fmt(restricted ? s.linked : s.total)}</span>
          <ArrowUpRight size={13} />
        </button>
      )
    })
  }, [layout, names, restricted, highlight])
  const fullLabel = full ? tr('退出全屏', 'Exit full screen') : tr('全屏查看', 'Full screen')
  return (
    <section
      className="atlas"
      data-sky={night ? 'night' : 'paper'}
      data-updating={updating}
      aria-label={tr('全站引理与依赖', 'Lemma atlas')}
    >
      <div className="atlas-header">
        <span className="atlas-count">
          <b>{fmt(counts.total)}</b> {tr('条引理', 'lemmas')}
          <i /> <b>{fmt(graph.links.length)}</b> {tr('条依赖', 'links')}
        </span>
        <div className="atlas-buttons">
          {graph.goal && (
            <button
              className="atlas-goal"
              type="button"
              aria-label={tr('追踪主命题', 'Trace conjecture')}
              title={tr('追踪主命题', 'Trace conjecture')}
              onClick={() => pick(graph.goal)}
            >
              <Target size={17} />
              <span>{tr('追踪主命题', 'Trace conjecture')}</span>
              <span className="atlas-short-goal" aria-hidden="true">
                {tr('主命题', 'Goal')}
              </span>
            </button>
          )}
          <button
            type="button"
            aria-pressed={restricted}
            className="atlas-linked"
            aria-label={tr('只看有路径', 'Connected only')}
            title={tr('只看有路径的引理', 'Show only lemmas with dependencies')}
            onClick={() => {
              clear()
              setLinkedOnly(!linkedOnly)
            }}
          >
            <GitFork size={16} />
            <span>{tr('只看有路径', 'Connected only')}</span>
          </button>
          <button
            type="button"
            aria-label={tr('依赖连线', 'Dependency links')}
            title={tr('全图背景连线，悬停仍可追踪路径', 'Background links. Hover paths remain visible.')}
            aria-pressed={edges}
            onClick={() => setEdges(!edges)}
          >
            <Waypoints size={17} />
            <span>{tr('依赖连线', 'Links')}</span>
          </button>
          <button type="button" title={fullLabel} aria-label={fullLabel} onClick={() => setFull(!full)}>
            {full ? <Shrink size={16} /> : <Expand size={16} />}
            <span>{fullLabel}</span>
          </button>
        </div>
      </div>
      <div
        className="atlas-plot"
        data-preview={!!hover}
        data-compact={layout?.compact}
        style={layout ? { '--atlas-panel-size': layout.panel + 'px' } : undefined}
        data-portrait={layout?.portrait}
        ref={plot}
      >
        <div className="atlas-picture" ref={picture}>
          <canvas
            ref={canvas}
            className="atlas-canvas"
            data-lemmas={graph.total}
            data-edges={graph.links.length}
            tabIndex={0}
            aria-label={tr(
              '全部引理，按斜杠搜索或用加减键缩放',
              'All lemmas. Press slash to search or plus and minus to zoom.',
            )}
            style={{ touchAction: full || scale > minScale ? 'none' : 'pan-y' }}
            onKeyDown={(e) => {
              if (e.key === '+' || e.key === '=') engine.current.zoom(1.8)
              if (e.key === '-') engine.current.zoom(1 / 1.8)
              if (e.key === '0') clear()
            }}
          />
          <canvas ref={preview} className="atlas-preview" aria-hidden="true" hidden />
        </div>
        <div className="atlas-layers" aria-hidden="true">
          <canvas ref={lens} />
          <canvas ref={veil} className="atlas-veil" hidden />
          <canvas ref={trails} className="atlas-motion" />
          <canvas ref={sparks} className="atlas-sparks" />
          <span className="atlas-point-ring" ref={cursor} hidden />
          {activeSector && motion && (
            <FieldSweep key={activeSector.field} sector={activeSector} restricted={restricted} />
          )}
        </div>
        {scale === 1 && !current && layout && (
          <Fields motion={motion} hidden={!!hover}>
            {fieldButtons}
          </Fields>
        )}
        {scale > 1 &&
          !current &&
          !searching &&
          badges.map(({ route: r, count, style, current: framed }) => {
            const description = groupCaption(names, r, count)
            return (
              <button
                key={r.field + '/' + r.id}
                type="button"
                className="atlas-route"
                data-route={r.id}
                data-sector={r.field}
                disabled={framed}
                style={style}
                title={description}
                aria-label={framed ? description : tr('查看路线 ', 'Inspect route ') + description}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') engine.current.indicate(r)
                }}
                onPointerLeave={() => engine.current.indicate(null)}
                onFocus={() => engine.current.indicate(r)}
                onBlur={() => engine.current?.indicate(null)}
                onClick={() => {
                  engine.current.indicate(null)
                  engine.current.field({ x: r.cx, y: r.cy, radius: r.radius })
                }}
              >
                <strong>{r.title}</strong>
                {style.maxWidth >= 150 && <span>{fmt(count)}</span>}
              </button>
            )
          })}
        {layout && (
          <Hover
            hover={searching ? null : hover}
            names={names}
            width={width}
            height={height}
            motion={motion}
            taken={!!focus && !!origin.current}
          />
        )}
        {focus && (
          <Detail
            motion={motion}
            origin={origin}
            where={(node) => engine.current?.where(node) ?? [width / 2, height / 2]}
            field={names[current.field]}
            compact={layout?.compact}
            short={height < 330}
            focus={focus}
            openGap={openGap}
            close={dismiss}
            pick={pick}
            deep={deep}
            toggle={() => {
              setEdges(true)
              setDeep(!deep)
            }}
          />
        )}
      </div>
      <div className="atlas-footer">
        <div className="atlas-key" role="group" aria-label={tr('按状态高亮', 'Highlight by status')}>
          {[
            ['proved', counts.proved],
            ['rest', counts.total - counts.proved],
            ['external', counts.external],
          ].map(
            ([id, count]) =>
              !!count && (
                <button
                  key={id}
                  type="button"
                  data-status={id}
                  aria-pressed={filter === id && !query}
                  onClick={() => {
                    dismiss()
                    setFilter(filter === id ? 'all' : id)
                  }}
                >
                  {labels[id]} <b>{fmt(count)}</b>
                </button>
              ),
          )}
        </div>
        <div
          className="atlas-tip"
          data-active={focus || matches || updating || activeSector ? true : undefined}
        >
          {updating
            ? tr('地图更新中，当前显示上一版', 'Updating the map. Showing the previous version.')
            : activeSector
              ? fieldSummary(activeSector, restricted)
              : focus
                ? tr('已聚焦', 'In focus') + ' · ' + fmt(focus.nodes.size)
                : matches
                  ? tr('已高亮', 'Highlighted') + ' · ' + fmt(matches.size)
                  : route
                    ? groupCaption(names, route)
                    : !topic && scale === 1
                      ? tr(
                          '外环显示通过比例 · 选择方向或双击放大',
                          'Rings show proved shares · Select an area or double-click to zoom',
                        )
                      : tr(
                          '点击路线名查看整组 · 悬停引理追踪依赖',
                          'Click a route name to frame the group · Hover a point to trace links',
                        )}
        </div>
        <div className="atlas-zoom">
          <button
            type="button"
            className="atlas-theme"
            title={changeSky + tr('，下次全站切换时同步', ' until the site theme changes')}
            aria-label={changeSky}
            onMouseDown={(event) => {
              if (plot.current.contains(document.activeElement)) event.preventDefault()
            }}
            onClick={() => swap(motion && 'fade', () => setNight((value) => !value))}
          >
            {night ? <Sun size={17} /> : <MoonStar size={17} />}
          </button>
          <button
            type="button"
            aria-label={tr('缩小', 'Zoom out')}
            onClick={() => engine.current.zoom(1 / 1.8)}
            disabled={scale <= minScale}
          >
            <Minus size={17} />
          </button>
          <span className="atlas-scale">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            aria-label={tr('放大', 'Zoom in')}
            onClick={() => engine.current.zoom(1.8)}
            disabled={scale >= maxZoom}
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            aria-label={tr('回到全图', 'Reset atlas')}
            title={tr('回到全图', 'Reset atlas')}
            onClick={clear}
          >
            <Crosshair size={17} />
          </button>
        </div>
      </div>
      {searching && (
        <Matches
          key={query}
          matches={matches}
          clear={clear}
          pick={pick}
          fresh={!searched.current}
          motion={motion}
        />
      )}
    </section>
  )
})

// Let the publisher finish a 5s cycle. If the edge cached an incomplete
// overview, allow its 30s TTL to expire and one stale-while-updating response.
// Spread the checks across clients and stop until another map loads.
const publicationDelays = [6000, 30000, 6000]

function usePublicationCheck(ready, waiting, active, refresh) {
  const [attempt, setAttempt] = useState(publicationDelays.length)
  const delay = publicationDelays[attempt]
  useEffect(() => {
    if (ready) {
      setAttempt(0)
      return
    }
    if (!waiting || !active || !delay) return
    let timer
    function schedule() {
      clearTimeout(timer)
      if (document.hidden) return
      timer = setTimeout(
        () => {
          setAttempt((n) => n + 1)
          refresh({ cancelRefetch: false })
        },
        delay + Math.random() * 3000,
      )
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [ready, waiting, active, delay, refresh])
}

export function LemmaAtlas({ overviewQuery, programs, visible, openGuide, ...props }) {
  const { data: overview, dataUpdatedAt, refetch: refresh } = overviewQuery
  const [progress, setProgress] = useState(null)
  const [published, setPublished] = useState(null)
  // On first load the verified CDN baseline plus an insertion patch is usable.
  // Once the reader has a map, wait for a complete CDN release before switching.
  const offered = topic ? null : atlasDescriptor(overview)
  const atlas = published && offered?.delta && published.delta !== offered.delta ? null : offered
  const { data, error, isError, refetch, isFetching } = useQuery({
    queryKey: [
      'atlas',
      topic,
      lang,
      overview.catalogue_revision,
      overview.counts.published,
      overview.counts.accepted,
      atlas,
    ],
    // A transient failure can recover on the next successful overview, even
    // when it advertises the same files. Never retry repeatedly on one poll.
    enabled: ({ state }) => {
      if (!visible) return false
      if (topic) return true
      if (!atlas) return false
      if (state.status !== 'error') return true
      return (
        (published !== null || state.error instanceof AtlasDeltaError) && state.errorUpdatedAt < dataUpdatedAt
      )
    },
    queryFn: ({ signal }) =>
      loadAtlas({
        topic,
        lang,
        atlas,
        counts: overview.counts,
        signal,
        onProgress: (a, b) => setProgress([a, b]),
      }),
    staleTime: topic ? 120000 : Infinity,
    retry: (attempt, error) => !!topic && attempt === 0 && error instanceof AtlasVersionError,
  })
  const candidate = useMemo(() => {
    if (!data) return null
    const routes = new Map((overview.tracks || []).map((t) => [t.id, localize(t.title, lang)]))
    routes.set('__goal', tr('强哥德巴赫猜想', 'Strong Goldbach'))
    routes.set('__core', tr('核心主干引理', 'Core lemmas'))
    routes.set('default', tr('未分类路线', 'Unclassified'))
    for (const [k, title] of programs) routes.set('program-' + k, title)
    return { graph: atlasGraph(data, programs, routes, !topic), programs, delta: atlas?.delta }
  }, [data, programs, overview.tracks, atlas?.delta])
  // Commit the graph with its own counts, labels and proof states. A failed
  // or cancelled request must never replace it with a partially updated map.
  useLayoutEffect(() => {
    if (!topic && candidate) setPublished(candidate)
  }, [candidate])
  const unavailable = !topic && (!atlas || !globalThis.crypto?.subtle)
  const waitingForRelease = !topic && !candidate && (!atlas || isError)
  usePublicationCheck(
    !!candidate,
    waitingForRelease,
    visible && !overviewQuery.isFetching && !isFetching,
    refresh,
  )
  const displayed = candidate ?? published
  if (displayed)
    return (
      <AtlasPlot graph={displayed.graph} programs={displayed.programs} updating={!candidate} {...props} />
    )

  if (unavailable || (isError && !isFetching)) {
    const waiting = unavailable || error instanceof AtlasDeltaError
    const message = topic
      ? tr('引理清单暂时无法同步。', 'The catalogue could not be synced.')
      : !globalThis.crypto?.subtle
        ? tr('请使用 HTTPS 打开页面以验证地图文件。', 'Open this page over HTTPS to verify the map files.')
        : waiting
          ? tr('引理地图暂时不可用，请稍后再看。', 'The lemma map is unavailable. Please check back shortly.')
          : tr('引理地图加载失败，请稍后重试。', 'The lemma map could not be loaded. Please try again later.')
    return (
      <div className="atlas atlas-loading" role="alert">
        <Scan size={32} aria-hidden="true" />
        <span>{message}</span>
        <div className="atlas-recovery">
          {!waiting && (
            <button type="button" onClick={() => refetch()}>
              {tr('重试', 'Retry')}
            </button>
          )}
          {(!topic || waiting) && (
            <button type="button" onClick={openGuide}>
              {tr('查看路线导览', 'Browse routes')}
            </button>
          )}
        </div>
      </div>
    )
  }
  return (
    <div className="atlas atlas-loading" role="status">
      <Scan size={32} />
      <span>
        {tr('正在载入引理全图', 'Loading the lemma atlas')}{' '}
        {progress ? progress.map(fmt).join(' / ') : fmt(overview.counts.published)}
      </span>
    </div>
  )
}
