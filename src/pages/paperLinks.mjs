import { lang } from '../js/config.mjs'

export const publicPage = '/?view=papers&lang=' + lang
// Matches the UTF-8 hex key used by the server's published record exports.
function paperKey(id) {
  return Array.from(new TextEncoder().encode(id), (b) => b.toString(16).padStart(2, '0')).join('')
}
export const paperAnchor = (id) => 'paper-' + paperKey(id)
export const paperPath = (id) => (lang === 'en' ? '/en/papers/' : '/papers/') + paperKey(id)
