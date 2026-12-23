import { deskSection, groupOf, groups, libraryParams } from './workspace.mjs'

// Only the content pane moves. History is authoritative for a return;
// lateral motion through siblings follows the visible order of the tabs.
export function transitionKind(from, to, back = false) {
  if (from.pathname !== to.pathname) return ''
  const a = deskSection(from.hash, from.search)
  const b = deskSection(to.hash, to.search)
  if (
    a === b ||
    to.hash.startsWith('#route=') ||
    (b === 'library' && (libraryParams(to.hash).lemma || to.searchParams.has('lemma')))
  )
    return ''
  const group = groupOf(a)
  if (group === groupOf(b) && groups[group]) {
    const order = groups[group]
    return order.indexOf(a) < order.indexOf(b) ? 'next' : 'previous'
  }
  return back ? 'return' : 'open'
}

// Scroll positions only live in this document, keyed by opaque browser history
// entries. No queries, private fragments or extra back-button steps are stored.
export function scrollMemory(limit = 40) {
  const positions = new Map()
  return {
    save(key, position) {
      if (!key || !Number.isFinite(position)) return
      positions.delete(key)
      positions.set(key, Math.max(0, position))
      if (positions.size > limit) positions.delete(positions.keys().next().value)
    },
    read: (key) => positions.get(key),
  }
}
