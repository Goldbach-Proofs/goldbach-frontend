import { lang, repository, tr } from './config.mjs'

export const tiers = {
  EX: ['Exceptional', tr('千禧年级突破', 'Millennium breakthrough')],
  UR: ['Ultra Rare', tr('世纪级突破', 'Breakthrough of the century')],
  SSR: ['Super Special Rare', tr('里程碑式突破', 'Milestone breakthrough')],
  SR: ['Super Rare', tr('顶尖研究成果', 'Outstanding research')],
  R: ['Rare', tr('领域重大突破', 'Major advance in the field')],
  N: ['Normal', tr('重要研究进展', 'Significant progress')],
  C: ['Common', tr('研究进展', 'Research progress')],
  '': ['', tr('暂未评级', 'Unrated')],
}

export const GRADE_KEYS = ['EX', 'UR', 'SSR', 'SR', 'R', 'N', 'C']
export const GRADE_RANK = { EX: 0, UR: 1, SSR: 2, SR: 3, R: 4, N: 5, C: 6, '': 7 }
export const HANDLE_RE = /^(?=.{1,39}$)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/
export const PROOF_REPO = repository + '/blob/main/'
export const PAGE_SIZE = 200

export function gradeInfo(grade) {
  const key = Object.prototype.hasOwnProperty.call(tiers, grade) ? grade : ''
  const index = GRADE_KEYS.indexOf(key)
  const level = index === -1 ? 0 : 7 - index
  const pair = tiers[key]
  return { grade: key, level, en: pair[0], zh: pair[1] }
}

export function hashStr(text) {
  let h = 0
  const value = String(text || '')
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) >>> 0
  return h
}

export function formatDate(ts) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

export function formatDateTime(ts) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return formatDate(ts) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

export function proofHref(file) {
  if (!file) return ''
  return PROOF_REPO + file.split('/').map(encodeURIComponent).join('/')
}

export function titleOf(item) {
  return item.plain?.zh || item.plain?.en || item.task_id
}

export function excerptOf(item) {
  return item.brief?.zh || item.brief?.en || item.plain?.en || ''
}

export function acceptedAt(item) {
  return item.submission?.finished_at || item.submission?.created_at || 0
}

export function gradeCounts(items) {
  const counts = {}
  for (const item of items) {
    const grade = item.rarity || ''
    counts[grade] = (counts[grade] || 0) + 1
  }
  return counts
}

export function deskCounts(items) {
  const counts = {}
  for (const item of items) {
    const desk = item.desk || ''
    counts[desk] = (counts[desk] || 0) + 1
  }
  return counts
}

export function statsOf(items) {
  const grades = gradeCounts(items)
  const desks = deskCounts(items)
  const totalPoints = items.reduce((sum, item) => sum + (item.points_awarded || 0), 0)
  const highest = GRADE_KEYS.find((grade) => grades[grade]) || ''
  return {
    accepted: items.length,
    desks: Object.keys(desks).filter(Boolean).length,
    points: totalPoints,
    highest,
    grades,
    deskCounts: desks,
  }
}

export function statsFromPayload(data, items = []) {
  const stats = data?.stats
  if (!stats) return statsOf(items)
  return {
    accepted: stats.accepted || 0,
    desks: stats.desks || 0,
    points: stats.points || 0,
    highest: stats.highest || '',
    grades: stats.grades || {},
    deskCounts: stats.desk_counts || {},
  }
}

export function filterProofs(items, { grade = 'all', desk = 'all', query = '' } = {}) {
  const needle = query.trim().toLowerCase()
  return items.filter((item) => {
    if (grade !== 'all' && (item.rarity || '') !== grade) return false
    if (desk !== 'all' && item.desk !== desk) return false
    if (!needle) return true
    const haystack = [
      item.task_id,
      item.module,
      item.desk,
      item.plain?.zh,
      item.plain?.en,
      item.brief?.zh,
      item.brief?.en,
      item.statement,
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(needle)
  })
}

export function sortProofs(items, sort = 'recent') {
  const list = items.slice()
  const recent = (a, b) => acceptedAt(b) - acceptedAt(a)
  const rank = (item) => (Object.prototype.hasOwnProperty.call(GRADE_RANK, item.rarity) ? GRADE_RANK[item.rarity] : 7)
  if (sort === 'grade') list.sort((a, b) => rank(a) - rank(b) || (b.power || 0) - (a.power || 0) || recent(a, b))
  else if (sort === 'power') list.sort((a, b) => (b.power || 0) - (a.power || 0) || recent(a, b))
  else if (sort === 'alpha') {
    const name = (item) => (lang === 'zh' ? item.plain?.zh : item.plain?.en) || titleOf(item)
    list.sort((a, b) => name(a).localeCompare(name(b), lang === 'zh' ? 'zh-Hans-CN' : 'en'))
  } else list.sort(recent)
  return list
}
