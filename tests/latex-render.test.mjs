import assert from 'node:assert/strict'
import test from 'node:test'
import { plainTextOf, renderMathIn, tokenizeBareMath } from '../src/js/latex.mjs'

test('bare math keeps extra edge parentheses as text and respects half-open intervals', () => {
  const opens = '('.repeat(4096)
  const closes = ')'.repeat(4096)
  for (const [prefix, body, suffix] of [
    [opens, '((x=1))', ''],
    ['', '((x=1))', closes],
    ['(', '((x)+f(y))', ''],
    ['', '(x≤4]', ''],
    ['', '[x≤4)', ''],
  ]) {
    const input = prefix + body + suffix
    const tokens = tokenizeBareMath(input)
    assert.deepEqual(
      tokens.filter((t) => t.type === 'math').map((t) => t.raw),
      [body],
    )
    assert.equal(tokens.map((t) => t.raw ?? t.value).join(''), input)
  }
  for (const input of ['[x≤4)))', '((x≤4]', '(x=1) + (y=2']) {
    assert.deepEqual(tokenizeBareMath(input), [{ type: 'text', value: input }])
  }
})

function container() {
  return {
    childNodes: [],
    append(...nodes) {
      this.childNodes.push(...nodes)
    },
  }
}

function leaf(value, closest = () => null) {
  const el = {
    tagName: 'SPAN',
    textContent: value,
    dataset: {},
    closest,
    querySelector: () => assert.fail('unexpected selector'),
    querySelectorAll: () => assert.fail('unexpected subtree scan'),
    insertBefore(fragment, anchor) {
      assert.equal(anchor, this.firstChild)
      this.output = fragment.childNodes
    },
    removeChild(node) {
      assert.equal(node, this.firstChild)
      this.firstChild = this.lastChild = null
    },
  }
  el.firstChild = el.lastChild = { nodeType: 3, nodeValue: value, parentElement: el, parentNode: el }
  return el
}

test('single text leaves skip tree walks but still honor exclusions, source text and render errors', (t) => {
  const calls = []
  for (const key of ['document', 'katex']) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
  }
  globalThis.document = {
    createTreeWalker: () => assert.fail('unexpected tree walk'),
    createDocumentFragment: container,
    createElement: container,
    createTextNode: (text) => text,
  }
  globalThis.katex = {
    render(value, host, options) {
      calls.push([value, options.displayMode, options.trust])
      if (value === 'bad') throw new Error('invalid math')
      host.append('rendered')
    },
  }

  const prose = leaf('普通文字 Plain text', () => assert.fail('unexpected ancestor lookup'))
  assert.equal(renderMathIn(prose), false)
  assert.equal(renderMathIn(leaf('x²', () => ({}))), false)
  assert.equal(
    renderMathIn(
      leaf('$x$', () => ({})),
      { wholeFormula: true },
    ),
    false,
  )
  assert.equal(renderMathIn(leaf('x²'), { bareMath: false }), false)
  assert.deepEqual(calls, [])

  const mixed = leaf('before $$x$$ and $bad$')
  assert.equal(renderMathIn(mixed, { inlineOnly: true }), true)
  assert.deepEqual(mixed.output, ['before ', 'rendered', ' and ', '$bad$'])
  assert.equal(plainTextOf(mixed), 'before $$x$$ and $bad$')

  const whole = leaf('$$z$$')
  assert.equal(renderMathIn(whole, { wholeFormula: true }), true)
  assert.equal(whole.output[0].className, 'math-formula-wrap')
  assert.deepEqual(whole.output[0].childNodes, ['rendered'])
  assert.deepEqual(calls, [
    ['x', false, false],
    ['bad', false, false],
    ['z', true, false],
  ])
})
