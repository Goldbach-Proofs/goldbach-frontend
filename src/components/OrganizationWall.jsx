import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Play, Search, X } from 'lucide-react'
import { tr } from '../js/config.mjs'
import { safeLink } from '../js/frontend.mjs'
import { logoPages } from '../js/marquee.mjs'
import { Dome, Orbit, OrganizationLink, OrganizationLogo } from './OrganizationShow'

function Emblem({ item, kind, order }) {
  return (
    <li style={{ '--order': order }}>
      <OrganizationLink item={item} kind={kind}>
        <span className="emblem-face" title={item.name}>
          <OrganizationLogo item={item} loading="lazy" />
          <span className="emblem-caption">{item.name}</span>
        </span>
      </OrganizationLink>
    </li>
  )
}

function useStillness() {
  const [still, setStill] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setStill(motion.matches)
    sync()
    motion.addEventListener('change', sync)
    return () => motion.removeEventListener('change', sync)
  }, [])
  return still
}

// The full, searchable list, or one page of it for readers who prefer a still
// page. Nothing here moves by itself.
function Board({ items, kind, heading, sponsor, showAll, control, onPages }) {
  const board = useRef(null)
  const swipe = useRef(null)
  const dragged = useRef(false)
  const [width, setWidth] = useState(0)
  const [first, setFirst] = useState(0)
  const [filter, setFilter] = useState('')
  const pages = logoPages(items.length, width, sponsor)
  const index = Math.max(
    0,
    pages.findIndex((p) => first < p.end),
  )
  const page = pages[index]
  const needle = filter.trim().toLowerCase()
  const current = showAll
    ? items.filter((item) => item.name.toLowerCase().includes(needle))
    : items.slice(page.start, page.end)
  useLayoutEffect(() => {
    const node = board.current
    const measure = () => setWidth(node.clientWidth)
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(node)
    return () => sizes.disconnect()
  }, [])
  const next = (by) => {
    if (!showAll && pages.length > 1) setFirst(pages[(index + pages.length + by) % pages.length].start)
  }
  useLayoutEffect(() => {
    control.current = { by: next }
    onPages(showAll ? null : { index, count: pages.length })
  })
  return (
    <div
      className="emblem-board"
      ref={board}
      onClickCapture={(e) => {
        // A horizontal swipe can otherwise follow the link under the finger.
        if (dragged.current && e.detail) {
          e.preventDefault()
          e.stopPropagation()
          dragged.current = false
        }
      }}
      onPointerDown={(e) => {
        dragged.current = false
        if (e.pointerType === 'mouse' || !e.isPrimary) return
        swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      }}
      onPointerUp={(e) => {
        const from = swipe.current
        swipe.current = null
        if (from?.id !== e.pointerId || showAll) return
        const dx = e.clientX - from.x
        if (Math.abs(dx) > Math.max(42, Math.abs(e.clientY - from.y) * 1.6)) {
          dragged.current = true
          next(dx < 0 ? 1 : -1)
        }
      }}
      onPointerCancel={() => {
        swipe.current = null
      }}
    >
      {showAll && (
        <label className="emblem-find">
          <Search size={16} aria-hidden />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label={tr('搜索', 'Find ') + heading}
            placeholder={tr('按单位名称搜索', 'Search by name')}
          />
          <span role="status">
            {current.length} / {items.length}
          </span>
        </label>
      )}
      <ul
        key={showAll ? 'all' : page.start}
        style={{ '--columns': pages[0].columns, '--emblem-rows': page.rows }}
        className="emblem-spread"
      >
        {current.map((item, i) => (
          <Emblem key={item.id} item={item} kind={kind} order={Math.min(i, 32)} />
        ))}
      </ul>
      {!current.length && <p>{tr('没有匹配的单位。', 'No matching organizations.')}</p>}
    </div>
  )
}

export function Wall({ wall, expanded = false }) {
  const { kind, heading, items } = wall
  const sponsor = kind === 'sponsor'
  const link = safeLink(wall.url)
  const still = useStillness()
  const control = useRef(null)
  const [paused, setPaused] = useState(false)
  const [showAll, setShowAll] = useState(expanded)
  const [pages, setPages] = useState(null)
  const [front, setFront] = useState(0)
  // A ring needs enough plates to close around the reader.
  const moving = !still && !showAll && items.length > 4
  const orbit = moving && (sponsor || items.length < 12)
  const paged = !moving && pages?.count > 1
  const step = (by) => control.current?.by(by)
  const counter = paged ? pages : orbit ? { index: front, count: items.length } : null
  // A dome turns by most of its visible width, an orbit by one sponsor.
  const stride = moving && !orbit ? 4 : 1
  return (
    <section
      className={'sponsor-wall sponsor-wall-' + kind}
      id={wall.id}
      aria-label={heading}
      data-expanded={showAll}
      data-show={orbit ? 'orbit' : moving ? 'dome' : 'board'}
    >
      <div className="shell sponsor-heading">
        <h2>
          {heading}
          <span>{items.length}</span>
        </h2>
        {link && (
          <a className="text-link" href={link}>
            {wall.link}
            <ArrowUpRight size={14} aria-hidden />
          </a>
        )}
        {(moving || paged) && (
          <div
            className="emblem-controls"
            role="group"
            aria-label={heading}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                step(e.key === 'ArrowLeft' ? -stride : stride)
              }
            }}
          >
            <button type="button" aria-label={tr('上一组', 'Previous group')} onClick={() => step(-stride)}>
              <ArrowLeft size={16} />
            </button>
            {counter && (
              <span aria-live={moving && !paused ? 'off' : 'polite'}>
                {counter.index + 1} / {counter.count}
              </span>
            )}
            <button type="button" aria-label={tr('下一组', 'Next group')} onClick={() => step(stride)}>
              <ArrowRight size={16} />
            </button>
            {moving && (
              <button
                type="button"
                aria-label={
                  paused ? tr('继续自动转动', 'Resume rotation') : tr('暂停自动转动', 'Pause rotation')
                }
                onClick={() => setPaused(!paused)}
              >
                {paused ? <Play size={14} /> : <Pause size={14} />}
              </button>
            )}
          </div>
        )}
        {(moving || paged || showAll) && items.length > 0 && (
          <button
            className="emblem-expand"
            type="button"
            aria-expanded={showAll}
            onClick={() => setShowAll(!showAll)}
          >
            {showAll ? (
              <>
                <X size={14} />
                {tr('收起', 'Collapse')}
              </>
            ) : (
              tr('查看全部', 'Show all')
            )}
          </button>
        )}
      </div>
      {!items.length ? null : orbit ? (
        <Orbit
          items={items}
          kind={kind}
          label={heading}
          paused={paused}
          control={control}
          onFront={setFront}
        />
      ) : moving ? (
        <Dome items={items} kind={kind} label={heading} paused={paused} control={control} />
      ) : (
        <div className="shell">
          <Board
            key={showAll ? 'all' : 'pages'}
            items={items}
            kind={kind}
            heading={heading}
            sponsor={sponsor}
            showAll={showAll}
            control={control}
            onPages={(next) =>
              setPages((old) => (old?.index === next?.index && old?.count === next?.count ? old : next))
            }
          />
        </div>
      )}
    </section>
  )
}
