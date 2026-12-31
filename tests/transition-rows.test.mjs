import assert from 'node:assert/strict'
import test from 'node:test'

test('row entrances measure the visible slice before starting any animations', async (t) => {
  const media = new EventTarget()
  globalThis.window = { innerHeight: 200, matchMedia: () => media }
  t.after(() => delete globalThis.window)
  const { staggerIn } = await import('../src/js/motion.mjs')
  const calls = []
  const rows = [-60, -10, 40, 180, 230, 280].map((top) => ({
    getBoundingClientRect() {
      calls.push(['read', top])
      return { top, bottom: top + 50 }
    },
    animate([from], { delay, duration }) {
      calls.push(['start', top, from.transform, delay, duration])
    },
  }))
  for (const turn of [0, 1, -1]) {
    calls.length = 0
    staggerIn(rows, turn)
    const transform = turn
      ? `translateX(calc(${turn} * min(1.75rem, var(--gutter, 1rem))))`
      : 'translateY(.9rem)'
    assert.deepEqual(calls, [
      ...[-60, -10, 40, 180, 230].map((top) => ['read', top]),
      ...[-10, 40, 180].map((top, i) => ['start', top, transform, i * 20, turn ? 380 : 460]),
    ])
  }
  calls.length = 0
  media.matches = true
  media.dispatchEvent(new Event('change'))
  staggerIn(rows)
  assert.deepEqual(calls, [])
})
