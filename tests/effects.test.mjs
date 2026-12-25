import assert from 'node:assert/strict'
import test from 'node:test'
import { effectsLevel, subscribeEffects } from '../src/js/effects.mjs'

test('full quality is the default even without device hints', () => {
  assert.equal(effectsLevel(), 'high')
  const unsubscribe = subscribeEffects(() => assert.fail('unexpected change'))
  unsubscribe()
})

test('only reduced motion changes the level, including on history restore', async (t) => {
  const media = new EventTarget()
  const browser = new EventTarget()
  const dataset = {}
  Object.assign(browser, { document: { documentElement: { dataset } }, matchMedia: () => media })
  Object.defineProperty(browser, 'localStorage', { get: () => assert.fail('legacy preferences read') })
  globalThis.window = browser
  t.after(() => delete globalThis.window)
  const effects = await import('../src/js/effects.mjs?browser')
  const changes = []
  const unsubscribe = effects.subscribeEffects(() => changes.push(effects.effectsLevel()))
  assert.equal(dataset.effects, 'high')
  media.matches = true
  media.dispatchEvent(new Event('change'))
  media.matches = false
  browser.dispatchEvent(new Event('pageshow'))
  unsubscribe()
  media.matches = true
  media.dispatchEvent(new Event('change'))
  assert.deepEqual(changes, ['low', 'high'])
  assert.equal(dataset.effects, 'low')
})
