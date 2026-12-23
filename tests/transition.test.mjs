import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scrollMemory, transitionKind } from '../src/features/desks/transition.mjs'

const pane = (a, b, back = false) =>
  transitionKind(new URL('https://example.org/' + a), new URL('https://example.org/' + b), back)
test('pane motion separates history returns, tab order and nested changes', () => {
  assert.equal(pane('#top', '#records'), 'open')
  assert.equal(pane('#records', '#top', true), 'return')
  assert.equal(pane('#library', '#status'), 'next')
  assert.equal(pane('#status', '#lemmas'), 'previous')
  assert.equal(pane('#updates', '#verification-log'), 'next')
  assert.equal(pane('#rankings', '#donations'), 'next')
  assert.equal(pane('#groups', '#join'), 'previous')
  assert.equal(pane('#records', '#verification-log'), '')
  assert.equal(pane('#library', '#library?page=2'), '')
  assert.equal(pane('#status', '#library?q=abc&lemma=L-ab'), '')
  assert.equal(pane('#library', '#library?lemma=L-ab'), '')
  assert.equal(pane('#top', '#route=prime'), '')
  assert.equal(pane('#top', '#try'), '')
  assert.equal(pane('#top', 'community/'), '')
})

test('positions live in a bounded collection indexed by opaque history keys', () => {
  const memory = scrollMemory(2)
  memory.save('a', 80)
  memory.save('b', 42)
  memory.save('a', 100)
  memory.save('c', 0)
  memory.save(undefined, 77)
  memory.save('d', NaN)
  assert.equal(memory.read('a'), 100)
  assert.equal(memory.read('b'), undefined)
  assert.equal(memory.read('c'), 0)
  assert.equal(memory.read(undefined), undefined)
  memory.save('a', -50)
  assert.equal(memory.read('a'), 0)
})
