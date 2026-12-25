import { useLayoutEffect, useRef } from 'react'
import { motionEnabled } from '../features/desks/feedback'
import { Badge, CardExcerpt } from './PaperBadge'
import '../pages/papers.css'

export function PaperGrid({ managing = false, children }) {
  const grid = useRef(null)
  useLayoutEffect(() => {
    if (managing || !motionEnabled()) return
    const deck = grid.current
    const bounds = deck.getBoundingClientRect()
    const cards = Array.from(deck.children)
      .map((card) => ({ card, rect: card.getBoundingClientRect() }))
      .filter(({ rect }) => rect.top < window.innerHeight && rect.bottom > 0)
    if (!cards.length) return

    // Deal from a shared stack near the top of the first visible row.
    const origin = bounds.left + bounds.width / 2
    cards.forEach(({ card, rect }, index) => {
      card.style.setProperty('--deal-x', origin - rect.left - rect.width / 2 + 'px')
      card.style.setProperty('--deal-y', cards[0].rect.top - rect.top - 54 + 'px')
      card.style.setProperty('--deal-delay', Math.min(index, 6) * 95 + 'ms')
      card.classList.add('paper-deal')
    })
    const events = new AbortController()
    function finish() {
      events.abort()
      window.clearTimeout(timer)
      cards.forEach(({ card }) => {
        card.classList.remove('paper-deal')
        for (const key of ['--deal-x', '--deal-y', '--deal-delay']) card.style.removeProperty(key)
      })
    }
    const timer = window.setTimeout(finish, 1320)
    for (const event of ['focusin', 'pointerdown', 'resize']) {
      window.addEventListener(event, finish, { signal: events.signal })
    }
    return finish
  }, [managing])

  return (
    <div className="paper-grid" ref={grid}>
      {children}
    </div>
  )
}

export function PaperCard({
  grade,
  variant,
  controls,
  meta,
  title,
  authors,
  excerpt,
  onOpen,
  expandLabel,
  children,
  ...props
}) {
  return (
    <article {...props} className="paper-entry" data-grade={grade || ''}>
      <div className="paper-tools paper-head">
        <Badge grade={grade} variant={variant} />
        {controls}
      </div>
      <div className="paper-tools">{meta}</div>
      <h2>{title}</h2>
      <p className="paper-authors">{authors}</p>
      {excerpt && <CardExcerpt>{excerpt}</CardExcerpt>}
      {onOpen && (
        <button type="button" className="paper-expand" aria-haspopup="dialog" onClick={onOpen}>
          {expandLabel}
        </button>
      )}
      {children}
    </article>
  )
}
