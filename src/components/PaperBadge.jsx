import { useLayoutEffect, useRef } from 'react'
import { Formula } from './Common'
import { tiers } from '../js/my-proofs.mjs'

export function StarChart({ level, variant }) {
  const points = Array.from({ length: 12 }, (_, i) =>
    [Math.cos((i * Math.PI) / 6) * 65, Math.sin((i * Math.PI) / 6) * 65].map(Math.round),
  )
  return (
    <svg
      className="paper-chart"
      viewBox="-420 -64 620 128"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <g opacity=".65" strokeWidth=".8">
        {[51, 56, 76, 84, 142, 174].map((radius) => (
          <circle key={radius} r={radius} />
        ))}
        <circle r="70" strokeWidth="5" strokeDasharray="1 5.11" />
        <circle r="150" strokeWidth="8" strokeDasharray="1 6.85" />
        {points.map(([x, y], i) => (
          <g key={i}>
            <path d={'M' + x + ' ' + y + 'L' + points[(i + 5) % 12].join(' ')} />
            <circle cx={x} cy={y} r="2.5" fill="currentColor" />
          </g>
        ))}
        <ellipse rx="274" ry="27" transform="rotate(-12)" />
        <ellipse rx="248" ry="54" transform="rotate(16)" />
        <path d="M-430 0H205 M-360 4H-90M90 -4H205" />
      </g>
      <g transform={'rotate(' + (variant % 4) * 11.25 + ')'}>
        <g className="paper-emblem">
          {[0, 90, 180, 270].map((deg) => (
            <g key={deg} transform={'rotate(' + deg + ')'}>
              <path d="M0 -54L10 -15L31 -31L15 -10L54 0L0 0Z" fill="currentColor" strokeWidth="1" />
              <path d="M0 -54L0 -12L10 -15Z M31 -31L9 -9L15 -10Z" fill="var(--sky)" stroke="none" />
            </g>
          ))}
          <path d="M0 -22L17 0L0 22L-17 0Z" fill="var(--sky)" strokeWidth="2" />
          <path d="M0 -14L10 0L0 14L-10 0Z" fill="white" />
        </g>
      </g>
      {Array.from({ length: 24 + level * 6 }, (_, i) => (
        <path
          key={i}
          transform={
            'translate(' +
            (((i * 137) % 615) - 416) +
            ' ' +
            (((i * i * 17 + i * 7) % 127) - 63) +
            ') scale(' +
            (i % 5 === 0 ? 1.5 : 0.3 + (i % 4) * 0.15) +
            ')'
          }
          fill="white"
          stroke="none"
          d="M0 -5L1 -1L4 0L1 1L0 5L-1 1L-4 0L-1 -1Z"
        />
      ))}
    </svg>
  )
}

export function Badge({ grade, variant = 0 }) {
  const [full, label] = tiers[grade] || tiers['']
  if (!grade) return <span className="paper-unrated">{label}</span>
  const level = 7 - Object.keys(tiers).indexOf(grade)
  return (
    <div className="paper-badge" title={full}>
      <StarChart level={level} variant={variant} />
      <strong>{grade}</strong>
      <span className="tier-caption">
        <span aria-hidden="true" className="tier-stars">
          {'★'.repeat(level)}
        </span>
        {label}
      </span>
      <span aria-hidden="true" className="tier-english">
        {full}
      </span>
    </div>
  )
}

export function CardExcerpt({ children }) {
  const slot = useRef(null)
  useLayoutEffect(() => {
    const box = slot.current
    const text = box.firstElementChild
    // The flex slot is independent of the clamped text, so fitting never grows a grid row.
    function fit() {
      const height = box.clientHeight
      if (!height) return
      let lines = Math.max(1, Math.floor((height + 0.5) / parseFloat(getComputedStyle(text).lineHeight)))
      text.style.webkitLineClamp = String(lines)
      // Display math and tall inline fractions can occupy more than one line.
      while (lines > 1 && text.offsetHeight > height) {
        text.style.webkitLineClamp = String(--lines)
      }
    }
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [children])
  return (
    <div className="paper-excerpt-slot" ref={slot}>
      <Formula as="p" className="paper-excerpt" inline={false}>
        {children}
      </Formula>
    </div>
  )
}
