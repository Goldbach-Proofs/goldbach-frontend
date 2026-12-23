import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Building2, Pause, Play, Search, X } from 'lucide-react'
import { tr } from '../js/config.mjs'
import { safeLink } from '../js/frontend.mjs'
import { logoPages, waveDelay } from '../js/marquee.mjs'

function Emblem({ item, kind, delay, visible }) {
  const href = safeLink(item.website)
  const image = safeLink(item.logo_url)
  const [broken, setBroken] = useState(null)
  const zhihu = item.name === '知乎科学'
  const face = (
    <span className="emblem-face" title={item.name}>
      {image && broken !== image ? (
        <img
          src={image}
          alt=""
          loading={visible ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onError={() => setBroken(image)}
        />
      ) : (
        <Building2 size={30} strokeWidth={1.35} aria-hidden />
      )}
      <span className="emblem-caption">{item.name}</span>
    </span>
  )
  return (
    <li style={{ '--wave-delay': delay + 'ms' }}>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener ugc nofollow"
          data-partner-id={zhihu ? 'zhihu' : 'sponsor_' + item.id}
          data-placement-id={'wall_' + kind}
          data-destination-id={zhihu ? 'science' : 'website'}
        >
          {face}
          <ArrowUpRight size={14} aria-hidden />
        </a>
      ) : (
        face
      )}
    </li>
  )
}

export function Wall({ wall, expanded = false }) {
  const { kind, heading, items } = wall
  const sponsor = kind === 'sponsor'
  const link = safeLink(wall.url)
  const board = useRef(null)
  const swipe = useRef(null)
  const dragged = useRef(false)
  const [width, setWidth] = useState(0)
  const [visible, setVisible] = useState(false)
  const [reduced, setReduced] = useState(true)
  const [paused, setPaused] = useState(false)
  const [showAll, setShowAll] = useState(expanded)
  const [filter, setFilter] = useState('')
  const [turn, setTurn] = useState({ first: 0 })
  const pages = logoPages(items.length, width, sponsor)
  const index = Math.max(
    0,
    pages.findIndex((p) => turn.first < p.end),
  )
  const page = pages[index]
  const flipping = !showAll && turn.old && !reduced && turn.width === width
  const rotatable = !showAll && pages.length > 1 && width > 0
  const needle = filter.trim().toLowerCase()
  const current = showAll
    ? items.filter((item) => item.name.toLowerCase().includes(needle))
    : items.slice(page.start, page.end)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const playing = rotatable && visible && !paused && !hovered && !focused && !reduced

  function next(by) {
    if (!rotatable) return
    setTurn({
      first: pages[(index + pages.length + by) % pages.length].start,
      old: reduced ? null : page,
      by,
      width,
    })
  }

  useLayoutEffect(() => {
    const node = board.current
    if (!node) return
    const measure = () => setWidth(node.clientWidth)
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(node)
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(motion.matches)
    sync()
    motion.addEventListener('change', sync)
    let inView = false
    const check = () => setVisible(inView && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      check()
    })
    observer.observe(node)
    document.addEventListener('visibilitychange', check)
    return () => {
      observer.disconnect()
      sizes.disconnect()
      document.removeEventListener('visibilitychange', check)
      motion.removeEventListener('change', sync)
    }
  }, [Boolean(items.length)])

  useEffect(() => {
    if (!turn.old) return
    const end = setTimeout(() => setTurn({ first: turn.first }), 960)
    return () => clearTimeout(end)
  }, [turn])
  useEffect(() => {
    if (!playing) return
    const period = sponsor ? 10600 : 8400
    // Only warm the next visible group, and only shortly before its turn.
    const preload = setTimeout(() => {
      const following = pages[(index + 1) % pages.length]
      for (const item of items.slice(following.start, following.end)) {
        const url = safeLink(item.logo_url)
        if (!url) continue
        const mark = new Image()
        mark.fetchPriority = 'low'
        mark.src = url
      }
    }, period - 2200)
    const timer = setTimeout(() => next(1), period)
    return () => {
      clearTimeout(preload)
      clearTimeout(timer)
    }
  }, [playing, page.start, width, items, sponsor])

  function begin(e) {
    dragged.current = false
    if (e.pointerType === 'mouse' || !e.isPrimary || !rotatable) return
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  function end(e) {
    const from = swipe.current
    swipe.current = null
    if (from?.id !== e.pointerId) return
    const dx = e.clientX - from.x
    if (Math.abs(dx) > Math.max(42, Math.abs(e.clientY - from.y) * 1.6)) {
      dragged.current = true
      next(dx < 0 ? 1 : -1)
    }
  }
  const spread = (list, frame, retiring = false) => (
    <ul
      key={showAll ? 'all' : frame.start}
      style={{ '--columns': frame.columns, '--emblem-rows': frame.rows }}
      className="emblem-spread"
      data-face={retiring ? 'outgoing' : flipping ? 'incoming' : undefined}
      aria-hidden={retiring || undefined}
      inert={retiring}
    >
      {list.map((item, i) => (
        <Emblem
          key={item.id}
          item={item}
          kind={kind}
          visible={visible && !showAll}
          delay={flipping ? waveDelay(i, frame.columns, turn.by < 0) : 0}
        />
      ))}
    </ul>
  )
  return (
    <section
      className={'shell sponsor-wall sponsor-wall-' + kind}
      id={wall.id}
      aria-label={heading}
      data-expanded={showAll}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setHovered(true)
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={(e) => setFocused(board.current?.contains(e.target) || e.target.matches(':focus-visible'))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false)
      }}
    >
      <div className="sponsor-heading">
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
        {rotatable && (
          <div
            className="emblem-controls"
            role="group"
            aria-label={heading}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                next(e.key === 'ArrowLeft' ? -1 : 1)
              }
            }}
          >
            <button type="button" aria-label={tr('上一组', 'Previous group')} onClick={() => next(-1)}>
              <ArrowLeft size={16} />
            </button>
            <span aria-live={playing ? 'off' : 'polite'}>
              {index + 1} / {pages.length}
            </span>
            <button type="button" aria-label={tr('下一组', 'Next group')} onClick={() => next(1)}>
              <ArrowRight size={16} />
            </button>
            {!reduced && (
              <button
                type="button"
                aria-label={
                  paused ? tr('继续自动翻页', 'Resume rotation') : tr('暂停自动翻页', 'Pause rotation')
                }
                onClick={() => {
                  if (paused) setFocused(false)
                  setPaused(!paused)
                }}
              >
                {paused ? <Play size={14} /> : <Pause size={14} />}
              </button>
            )}
          </div>
        )}
        {items.length > 0 && (pages.length > 1 || showAll) && (
          <button
            className="emblem-expand"
            type="button"
            aria-expanded={showAll}
            onClick={() => {
              setShowAll(!showAll)
              setTurn({ first: page.start })
              setFilter('')
            }}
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
      {items.length > 0 && (
        <div
          className="emblem-board"
          ref={board}
          data-turn={turn.by < 0 ? 'back' : 'next'}
          onClickCapture={(e) => {
            // A horizontal swipe can otherwise follow the link under the finger.
            if (dragged.current && e.detail) {
              e.preventDefault()
              e.stopPropagation()
              dragged.current = false
            }
          }}
          onPointerDown={begin}
          onPointerUp={end}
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
          {flipping && spread(items.slice(turn.old.start, turn.old.end), turn.old, true)}
          {spread(current, showAll ? pages[0] : page)}
          {!current.length && <p>{tr('没有匹配的单位。', 'No matching organizations.')}</p>}
        </div>
      )}
    </section>
  )
}
