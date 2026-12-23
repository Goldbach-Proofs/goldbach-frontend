import { useState, useSyncExternalStore } from 'react'
import { Star } from 'lucide-react'
import { tr } from '../../js/config.mjs'
import { savedKey, publicId, readList, maxSaved } from './saved.mjs'

const updated = 'goldbach:saved'
let ephemeral = null
function snapshot() {
  if (ephemeral !== null) return ephemeral
  try {
    return localStorage.getItem(savedKey) || '[]'
  } catch {
    return '[]'
  }
}
function subscribe(notify) {
  const sync = (e) => {
    if (e.key === savedKey || e.key === null) notify()
  }
  window.addEventListener('storage', sync)
  window.addEventListener(updated, notify)
  return () => {
    window.removeEventListener('storage', sync)
    window.removeEventListener(updated, notify)
  }
}
export function useSaved() {
  return readList(useSyncExternalStore(subscribe, snapshot))
}
function commit(ids) {
  const raw = JSON.stringify(ids)
  try {
    if (ids.length) localStorage.setItem(savedKey, raw)
    else localStorage.removeItem(savedKey)
    ephemeral = null
  } catch {
    ephemeral = raw
  }
  window.dispatchEvent(new Event(updated))
}

export function SaveTask({ id }) {
  const ids = useSaved()
  const [limit, setLimit] = useState(false)
  if (!publicId(id)) return null
  const saved = ids.includes(id)
  const full = !saved && ids.length >= maxSaved
  function change(event) {
    setLimit(full)
    if (full) return
    if (!saved && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      event.currentTarget
        .querySelector('svg')
        ?.animate?.(
          [
            { transform: 'scale(.8) rotate(-24deg)' },
            { transform: 'scale(1.22) rotate(9deg)', offset: 0.48 },
            { transform: 'none' },
          ],
          { duration: 300, easing: 'cubic-bezier(.24,.74,.22,1)' },
        )
    }
    commit(saved ? ids.filter((item) => item !== id) : [id, ...ids])
  }
  return (
    <span className="task-save">
      <button
        type="button"
        aria-pressed={saved}
        title={tr(
          '只在本浏览器保存题号，可在「查状态」查看',
          'Save just the public ID in this browser. See Status.',
        )}
        onClick={change}
      >
        <Star size={15} aria-hidden fill={saved ? 'currentColor' : 'none'} />
        {saved ? tr('已关注', 'Following') : tr('关注', 'Follow')}
      </button>
      {limit && full && (
        <small role="status">
          {tr('最多关注 6 题，请先在「查状态」取消一题。', 'Unfollow a task in Status first. Limit of six.')}
        </small>
      )}
      {saved && ephemeral !== null && <small role="status">{tr('仅本次浏览有效', 'This tab only')}</small>}
    </span>
  )
}
