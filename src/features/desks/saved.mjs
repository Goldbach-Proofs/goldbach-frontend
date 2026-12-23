// Opt in per public lemma. Do not store searches, server replies or user identifiers.
export const savedKey = 'goldbach.public-lemmas.v1'
export const maxSaved = 6
export function publicId(value) {
  return typeof value === 'string' && /^L-[A-Za-z0-9_.-]{1,200}$/.test(value)
}

export function readList(raw) {
  try {
    const list = JSON.parse(raw)
    if (Array.isArray(list)) return [...new Set(list.filter(publicId))].slice(0, maxSaved)
  } catch {}
  return []
}

export function statusHash(term = '') {
  const q = term.trim().slice(0, 160)
  return q ? '#status?' + new URLSearchParams({ q }) : '#status'
}
export function statusTerm(hash) {
  return hash.startsWith('#status?')
    ? (new URLSearchParams(hash.slice(8)).get('q') || '').trim().slice(0, 160)
    : ''
}
