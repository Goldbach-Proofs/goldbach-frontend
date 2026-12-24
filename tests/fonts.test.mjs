import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { navigation } from '../src/features/desks/workspace.mjs'

const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
const css = read('css/fonts.css')
const chinese = (text) => [...new Set(text)].filter((c) => /[\p{Script=Han}，。？！：；「」（）]/u.test(c))

function ranges(file) {
  const face = css.split('@font-face').find((part) => part.includes('/' + file + '.woff2'))
  return face
    .match(/unicode-range:([^;]+);/)[1]
    .split(',')
    .map((range) =>
      range
        .trim()
        .slice(2)
        .split('-')
        .map((code) => parseInt(code, 16)),
    )
}
const covers = (list, c) =>
  list.some(([from, to = from]) => c.codePointAt(0) >= from && c.codePointAt(0) <= to)

test('each headline font declares exactly the characters it was built from', () => {
  for (const name of ['display', 'titles', 'topics', 'reserve']) {
    const kept = [...new Set(read(`fonts/${name}.txt`).replace(/\s/g, ''))]
    const list = ranges('goldbach-' + name)
    assert.deepEqual(
      kept.filter((c) => !covers(list, c)),
      [],
      name,
    )
    assert.equal(
      list.reduce((sum, [from, to = from]) => sum + to - from + 1, 0),
      kept.length,
      name,
    )
    assert.equal(
      readFileSync(new URL(`../src/fonts/goldbach-${name}.woff2`, import.meta.url)).toString('latin1', 0, 4),
      'wOF2',
    )
  }
})

test('home headlines and page names never mix in a fallback font', () => {
  const home = read('features/desks/GoldbachPrelude.jsx')
  const headings = [...home.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/g)].map((m) => m[1])
  // HistoryFrame renders its h2 from the archive entries.
  const archiveTitles = [...home.matchAll(/title: tr\('([^']+)'/g)].map((m) => m[1])
  assert.deepEqual(archiveTitles, ['华罗庚的讨论班', '陈景润的七年'])
  const headlines = [...headings, ...archiveTitles].join('')
  assert.ok(chinese(headlines).length > 20)
  const display = ranges('goldbach-display')
  assert.deepEqual(
    chinese(headlines).filter((c) => !covers(display, c)),
    [],
  )
  const titles = ranges('goldbach-titles')
  const names = Object.values(navigation('zh', true))
    .map((page) => page.label)
    .join('')
  assert.deepEqual(
    chinese(names).filter((c) => !covers(titles, c)),
    [],
  )
})
