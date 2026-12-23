const assert = require('node:assert/strict')
const test = require('node:test')
const { initShareCard } = require('../src/js/share-card.js')

function loadShareCard() {
  const window = {}
  const document = {
    currentScript: null,
    baseURI: 'https://www.goldbach.tech/',
    documentElement: { lang: 'zh-CN' },
    getElementById: () => null,
  }
  window.document = document
  window.location = { hash: '', hostname: 'www.goldbach.tech' }
  initShareCard(window)
  return window.ShareCard
}

function approxGlyphWidth(str, fnt) {
  const match = String(fnt).match(/([\d.]+)px/)
  const size = match ? parseFloat(match[1]) : 16
  let width = 0
  for (const ch of String(str)) {
    if (/[\u3000-\u9fff\uff00-\uffef]/.test(ch)) width += size
    else if (/[,. ]/.test(ch)) width += size * 0.3
    else if (/[+#\-]/.test(ch)) width += size * 0.62
    else if (/[0-9]/.test(ch)) width += size * 0.56
    else width += size * 0.58
  }
  return width
}

function makeCanvas() {
  const draws = []
  const ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    setTransform() {},
    fillRect() {},
    beginPath() {},
    lineTo() {},
    ellipse() {},
    quadraticCurveTo() {},
    createLinearGradient() {
      return { addColorStop() {} }
    },
    createRadialGradient() {
      return { addColorStop() {} }
    },
    roundRect() {},
    moveTo() {},
    arcTo() {},
    arc() {},
    closePath() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    clip() {},
    drawImage() {},
    measureText(str) {
      return { width: approxGlyphWidth(str, this.font) }
    },
    fillText(str, x, y) {
      const size = parseFloat(String(this.font).match(/([\d.]+)px/)[1])
      draws.push({
        text: String(str),
        align: this.textAlign,
        x,
        y,
        size,
        font: this.font,
        color: this.fillStyle,
        width: approxGlyphWidth(str, this.font),
      })
    },
  }
  return {
    width: 0,
    height: 0,
    draws,
    getContext: () => ctx,
  }
}

function basePayload(stats) {
  return {
    lang: 'zh',
    generated_at: 1797254400,
    desk_count: 2,
    profile: { name: 'Alice', handle: 'alice', initial: 'A' },
    stats,
    lemmas: [],
    achievements: [],
    sites: [],
    overview: { desks: 22, published: 12000, accepted: 9000 },
    invite: { url: 'https://www.goldbach.tech/join-zh.txt' },
  }
}

test('global stats fit their cells, including long ranks, negative points and unranked users', async () => {
  for (const rank of ['12345', '尚未上榜', 'Unranked']) {
    const canvas = makeCanvas()
    const stats = [rank, '-1,234,567', '12,345'].map((value) => ({ label: 'stat', value }))
    await loadShareCard().render(canvas, basePayload(stats), { allowRemoteAvatar: false })
    stats.forEach(({ value }, i) => {
      const draw = canvas.draws.find((d) => d.text === value)
      assert.equal(draw.x, 170 + 280 * i)
      assert.ok(draw.width <= (i ? 248 : 152))
    })
  }
})

test('proofs and both progress articles expand the image without overflowing', async () => {
  const card = loadShareCard()
  const canvas = makeCanvas()
  const data = basePayload([])
  await card.render(canvas, data)
  const h = canvas.height
  data.lemmas = [
    { desk: '孪生素数', brief: 'Lemma'.repeat(90), points: 12345.5 },
    { desk: '强哥德巴赫猜想', brief: 'Short', points: 13 },
  ]
  data.achievements = ['2026-12-14', '2026-12-08'].map((date) => ({
    date,
    title: 'T'.repeat(80),
    detail: '新进展'.repeat(40),
  }))
  await card.render(canvas, data)
  assert.ok(canvas.height > h + 500)
  for (const value of [
    '我的最佳战绩',
    '孪生素数',
    '+12,345.5 分',
    '+13 分',
    '12.14',
    '12.08',
    '12,000',
    '9,000',
    '到百万人一起做数学',
  ]) {
    assert.ok(
      canvas.draws.some((d) => d.text === value),
      value,
    )
  }
  const bigScore = canvas.draws.find((d) => d.text === '+12,345.5 分')
  assert.ok(bigScore.width <= 148)
  for (const d of canvas.draws) {
    assert.ok(d.y < canvas.height / 2)
    if (d.text === 'T') assert.ok(d.x + d.width <= 846)
  }

  const enCanvas = makeCanvas()
  await card.render(enCanvas, {
    ...basePayload([]),
    lang: 'en',
    lemmas: [{ desk: 'Goldbach', brief: 'Top proof', points: 1250 }],
  })
  assert.ok(enCanvas.draws.some((d) => d.text === 'My top proofs'))
  assert.ok(enCanvas.draws.some((d) => d.text === '+1,250 pts'))
})

test('card collection strip and per-proof rarity badges render cleanly without overflow', async () => {
  const card = loadShareCard()
  const zhCanvas = makeCanvas()
  await card.render(zhCanvas, {
    ...basePayload([]),
    lang: 'zh',
    card_summary: {
      counts: { UR: 1, SSR: 2, SR: 5, R: 12, N: 0 },
      total: 20,
      highest_rarity: 'UR',
      highest_power: 69,
    },
    lemmas: [
      { desk: '强哥德巴赫猜想', brief: '对所有偶数 4≤n≤X 计数。公开基准为 Pintz。', points: 1587, rarity: 'SSR', power: 62 },
      { desk: 'Erdős 问题集', brief: '乘积空间算术化归链', points: 480, rarity: 'UR', power: 69 },
    ],
  })
  for (const expected of ['开卡战绩', 'UR', '×1', 'SSR', '×2', 'SR', '×5', 'R', '×12', '最高 UR', '+1,587 分']) {
    assert.ok(
      zhCanvas.draws.some((d) => d.text === expected),
      expected,
    )
  }
  for (const d of zhCanvas.draws) {
    assert.ok(d.y < zhCanvas.height / 2)
  }

  const enCanvas = makeCanvas()
  await card.render(enCanvas, {
    ...basePayload([]),
    lang: 'en',
    card_summary: {
      counts: { UR: 12, SSR: 34, SR: 56, R: 178, N: 9 },
      total: 289,
      highest_rarity: 'UR',
      highest_power: 72,
    },
    lemmas: [{ desk: 'Goldbach', brief: 'Major arc bound', points: 920, rarity: 'UR', power: 72 }],
  })
  for (const expected of ['Card deck', 'UR', '×12', 'SSR', '×34', 'SR', '×56', 'R', '×178', 'N', '×9']) {
    assert.ok(
      enCanvas.draws.some((d) => d.text === expected),
      expected,
    )
  }
})

test('large decks wrap all five tiers above the following section', async () => {
  const counts = { UR: 12345, SSR: 23456, SR: 34567, R: 45678, N: 56789 }
  for (const lang of ['zh', 'en']) {
    const canvas = makeCanvas()
    await loadShareCard().render(canvas, {
      ...basePayload([]),
      lang,
      card_summary: { counts },
      lemmas: lang === 'zh' ? [{ desk: '数论', brief: '命题', points: 10 }] : [],
    })
    const badges = canvas.draws.filter((d) => Object.hasOwn(counts, d.text))
    const totals = canvas.draws.filter((d) => d.text.startsWith('×'))
    assert.deepEqual(
      badges.map((d) => d.text),
      ['UR', 'SSR', 'SR', 'R', 'N'],
    )
    assert.deepEqual(
      totals.map((d) => d.text),
      ['×12,345', '×23,456', '×34,567', '×45,678', '×56,789'],
    )
    totals.forEach((total, i) => {
      const badge = badges[i]
      assert.ok(Math.abs(total.y - badge.y) < 5)
      assert.ok(badge.x + badge.width / 2 < total.x)
      assert.ok(total.x + total.width <= 828)
      const prev = totals[i - 1]
      if (prev && prev.y === total.y) assert.ok(prev.x + prev.width < badge.x - badge.width / 2)
    })
    const crown = canvas.draws.find((d) => d.text === (lang === 'zh' ? '最高 UR' : 'Best UR'))
    const heading = canvas.draws.find((d) => d.text === (lang === 'zh' ? '我的最佳战绩' : 'Community highlights'))
    const last = totals.at(-1)
    assert.ok(last.y > totals[0].y)
    assert.ok(Math.abs(crown.y - last.y) < 5)
    assert.ok(last.x + last.width < crown.x - crown.width / 2)
    assert.ok(last.y + 18 < heading.y - heading.size)
    assert.ok(canvas.draws.every((d) => d.y < canvas.height / 2))
  }
})

test('long proof titles leave room for the full score with and without a rarity badge', async () => {
  const canvas = makeCanvas()
  await loadShareCard().render(canvas, {
    ...basePayload([]),
    lang: 'en',
    lemmas: [
      { desk: 'Goldbach', brief: 'Bound '.repeat(20), points: 1234567890.25, rarity: 'SSR' },
      { desk: 'Goldbach', id: 'Lemma'.repeat(20), points: -1234567890.25 },
    ],
  })
  for (const [prefix, value] of [
    ['Bound', '+1,234,567,890.25 pts'],
    ['Lemma', '-1,234,567,890.25 pts'],
  ]) {
    const title = canvas.draws.find((d) => d.text.startsWith(prefix))
    const score = canvas.draws.find((d) => d.text === value)
    assert.ok(score, value)
    assert.equal(score.align, 'right')
    assert.ok(title.x + title.width + 12 <= score.x - score.width)
  }
})
