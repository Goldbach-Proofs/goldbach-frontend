import assert from 'node:assert/strict'
import test from 'node:test'
import { hardwareLevel, resolveEffects } from '../src/js/effects.mjs'

test('effects use coarse device hints, ignore unknown values and respect the limiting resource', () => {
  const detect = (hardwareConcurrency, deviceMemory) => hardwareLevel({ hardwareConcurrency, deviceMemory })
  assert.equal(detect(8, 8), 'high')
  assert.equal(detect(8, 2), 'low')
  assert.equal(detect(2, 8), 'low')
  assert.equal(detect(4, 8), 'balanced')
  assert.equal(detect(16, 4), 'balanced')
  assert.equal(detect(4), 'balanced')
  assert.equal(detect(undefined, 2), 'low')
  assert.equal(detect(8, 0), 'high')
  assert.equal(detect(NaN, Infinity), 'balanced')
  assert.equal(hardwareLevel(), 'balanced')
})

test('only auto follows hardware and data saver, and reduced motion overrides every selection', () => {
  for (const level of ['high', 'balanced', 'low']) {
    for (const mode of ['auto', 'high', 'balanced', 'low']) {
      assert.equal(resolveEffects(mode, level, false, false), mode === 'auto' ? level : mode)
      assert.equal(resolveEffects(mode, level, false, true), mode === 'auto' ? 'low' : mode)
      for (const saveData of [false, true]) assert.equal(resolveEffects(mode, level, true, saveData), 'low')
    }
  }
})
