/*
 * 【模块职责】微动效、减动效感知与分段滑块定位（motion.mjs）
 * 【设计意图】将 Web Animations API 动效、用户 `prefers-reduced-motion` 无障碍降级和分段指示条几何计算
 *            独立封装，避免动画细节散落到排行榜、地图与实时计数业务代码中。
 * 【核心实现】导出 `motionOK`、`settle`（单元素入场）、`staggerIn`（列表按阅读方向错峰入场）、`grow`（容器随内容长高）、
 *            `setLive`（实时数字更新闪烁）与 `placePill`（分段开关滑动底块定位）。
 */

import { effectsLevel } from './effects.mjs'

export const motionOK = () => typeof window !== 'undefined' && effectsLevel() !== 'low'
const UNFOLD = 'cubic-bezier(.22,.9,.24,1)' // --unfold
export const MAP_FLOW_SPEED = 2.1

export function settle(el, delay = 0, duration = 440, transform = 'translateY(.9rem)') {
  if (!el?.animate || !motionOK()) return
  el.animate(
    [
      { opacity: 0, transform },
      { opacity: 1, transform: 'none' },
    ],
    {
      duration,
      delay,
      easing: UNFOLD,
      fill: 'backwards',
    },
  )
}

// Rows settle one after another: from below when the list first appears, then
// from the side the reader turned to (1 forward, -1 back). Only rows on screen
// move, and never further than the page margin.
export function staggerIn(rows, turn = 0) {
  if (!motionOK()) return
  const aside = turn && `translateX(calc(${turn} * min(1.75rem, var(--gutter, 1rem))))`
  // Starting a transform invalidates styles. Measure the visible slice first
  // so the next row's bounds never force a flush of the preceding animation.
  const bottom = window.innerHeight
  const visible = []
  for (const row of rows) {
    const box = row.getBoundingClientRect()
    if (box.bottom < 0) continue
    if (box.top > bottom) break
    visible.push(row)
  }
  visible.forEach((row, order) => settle(row, order * 20, turn ? 380 : 460, aside || undefined))
}

// Content that arrives later stretches its panel instead of snapping it open.
export function grow(el, before) {
  const after = el.offsetHeight
  if (!before || !after || before === after || !motionOK()) return
  const frame = (height) => ({ height: height + 'px', overflow: 'hidden' })
  return el.animate?.([frame(before), frame(after)], { duration: 380, easing: UNFOLD })
}

export function setLive(el, text, value) {
  if (!el) return
  const previous = el.textContent
  if (previous !== text) {
    el.textContent = text
    if (motionOK()) {
      el.classList.remove('is-updated', 'is-arriving')
      void el.offsetWidth
      el.classList.add(previous && previous !== '—' ? 'is-updated' : 'is-arriving')
      el.addEventListener('animationend', () => el.classList.remove('is-updated', 'is-arriving'), {
        once: true,
      })
    }
  }
  if (value !== undefined) el.classList.toggle('is-zero', value === 0)
}

const pillProperties = ['--pill-x', '--pill-y', '--pill-w', '--pill-h']

function measurePill(group) {
  const on = group.querySelector('[aria-pressed="true"], .active')
  const width = on?.offsetWidth
  if (!width) return
  // Establish the offset parent before reading the button's local coordinates.
  if (!group.classList.contains('seg-pill')) group.classList.add('seg-pill')
  return [on.offsetLeft, on.offsetTop, width, on.offsetHeight]
}

function applyPill(group, bounds) {
  if (!bounds) {
    if (group.classList.contains('pill-ready')) group.classList.remove('pill-ready')
    return
  }
  for (let i = 0; i < pillProperties.length; i++) {
    const key = pillProperties[i]
    const value = bounds[i] + 'px'
    if (group.style.getPropertyValue(key) !== value) group.style.setProperty(key, value)
  }
  if (!group.classList.contains('pill-ready')) {
    void group.offsetWidth
    group.classList.add('pill-ready')
  }
}

export function placePill(group) {
  if (group) applyPill(group, measurePill(group))
}

export function placePills(groups) {
  // Keep resize/font measurements together before changing any custom properties.
  const bounds = Array.from(groups, measurePill)
  groups.forEach((group, i) => applyPill(group, bounds[i]))
}
