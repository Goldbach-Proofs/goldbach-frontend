import assert from 'node:assert/strict'
import test from 'node:test'
import { readList, statusHash, statusTerm } from '../src/features/desks/saved.mjs'
import {
  deskSection,
  groupOf,
  groups,
  libraryHash,
  libraryParams,
  navigation,
  primary,
} from '../src/features/desks/workspace.mjs'

test('public fragments and older links resolve to one workspace section', () => {
  const aliases = {
    '#top': 'top',
    '#route=prime': 'lemmas',
    '#lemmas': 'lemmas',
    '#lemma-search': 'library',
    '#roadmap': 'research-story',
    '#stage-results-news': 'updates',
    '#hua-birmingham': 'research-story',
    '#share-card': 'top',
    '#donations': 'top',
    '#rankings': 'top',
    '#verification-log': 'records',
    '#core-team': 'groups',
    '#proofmesh-prompt': 'join',
    '#elastic-verification-rollout': 'contribute',
    '#desk-activity': 'community',
    '#site-rankings': 'top',
    '#__proto__': 'top',
    '#random': 'top',
  }
  for (const [key, expected] of Object.entries(aliases)) assert.equal(deskSection(key), expected, key)
  assert.equal(deskSection('', '?lang=en&lemma=L-prime'), 'library')
  assert.equal(deskSection('#top', '?lemma=L-prime'), 'top')
  assert.equal(deskSection('#partners-v1', '', [{ id: 'partners-v1' }]), 'partners')
})

test('library links round-trip Unicode, Lean notation and pagination without leaking other parameters', () => {
  const value = {
    q: '素数 p + q = 2 * n ∧ x < y & #',
    state: 'available',
    rarity: 'SSR',
    page: 3,
    route: 'P3-abstract',
    lemma: 'L-a?b#c=d',
  }
  const hash = libraryHash({ ...value, draft: 'example' })
  assert.equal(deskSection(hash), 'library')
  assert.deepEqual(libraryParams(hash), value)
  assert.ok(!hash.includes('draft'))
  const targets = { ...value, state: 'target' }
  assert.deepEqual(libraryParams(libraryHash(targets)), targets)
  assert.equal(libraryHash({ state: 'all', rarity: 'all', page: 1 }), '#library')
  const empty = { q: '', state: 'all', rarity: 'all', page: 1, route: '', lemma: null }
  for (const part of [
    'page=0',
    'page=-1',
    'page=1.3',
    'page=Infinity',
    'page=1e18',
    'state=invalid',
    'rarity=bad',
  ]) {
    assert.deepEqual(libraryParams('#library?' + part), empty)
  }
  assert.equal(libraryParams('#library?q=' + 'x'.repeat(999)).q.length, 500)
  assert.equal(libraryParams('#library?route=' + 'x'.repeat(999)).route.length, 120)
  assert.deepEqual(libraryParams('#route=prime?q=old'), empty)
})

test('a single directory provides bilingual links inside and outside the main desk', () => {
  const keys = ['top', 'papers', 'my-proofs', ...Object.values(groups).flat()]
  assert.equal(new Set(keys).size, keys.length)
  for (const lang of ['zh', 'en']) {
    const local = navigation(lang, true),
      nested = navigation(lang, false)
    assert.deepEqual(Object.keys(local).sort(), [...keys].sort())
    for (const key of primary) assert.ok(local[key].label)
    for (const [name, entries] of Object.entries(groups)) {
      for (const key of entries) {
        assert.equal(groupOf(key), name)
        const a = local[key],
          b = nested[key]
        assert.ok(a.terms.includes(a.label.toLowerCase()))
        if (a.href.startsWith('#')) {
          assert.equal(
            deskSection(a.href),
            ['rankings', 'site-rankings', 'donations'].includes(key) ? 'top' : key,
          )
          assert.equal(b.href, '/?lang=' + lang + a.href)
        } else assert.equal(a.href, b.href)
        assert.ok(a.hint && a.hint === b.hint)
      }
    }
  }
})

test('public status links and saved IDs never restore arbitrary local values', () => {
  const term = '素数 q + # &'
  assert.equal(statusTerm(statusHash(term)), term)
  assert.equal(deskSection(statusHash(term)), 'status')
  assert.equal(statusHash('   '), '#status')
  assert.equal(statusTerm('#library?q=example'), '')
  assert.deepEqual(readList('broken'), [])
  assert.deepEqual(readList('{}'), [])
  assert.deepEqual(
    readList(JSON.stringify([null, 1, '#status', 'L-a/../../', 'L-test', 'L-test', 'L-a_b.1'])),
    ['L-test', 'L-a_b.1'],
  )
  assert.equal(readList(JSON.stringify(Array.from({ length: 8 }, (_, i) => 'L-' + i))).length, 6)
})
