import assert from 'node:assert/strict'
import { test as register, before, after } from 'node:test'
import { partition } from './partition.mjs'
import { loadEnv, preview } from 'vite'
import { chromium } from 'playwright-core'
import { fitFocus } from '../../src/js/atlas-camera.mjs'
import { atlasGraph, atlasLayout, traceAtlas } from '../../src/js/atlas-layout.mjs'
import { mockAtlas, mockBackend, overview, task } from './fixtures.mjs'

// The CLI timeout also covers the whole file. Limit individual cases separately.
const test = partition((name, fn) => register(name, { timeout: 60000 }, fn), process.env.BROWSER_SHARD)
let server, browser, base
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  base = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
})
after(async () => {
  await browser?.close()
  server?.httpServer.closeAllConnections()
  await server?.close()
})

const latestReport = '2119461558631789802'
function readReport(id = latestReport) {
  return {
    cookies: [],
    origins: [{ origin: base, localStorage: [{ name: 'goldbach.stage-news.zhihu-' + id, value: '1' }] }],
  }
}

async function visit(
  t,
  path,
  width = 1440,
  configure,
  expected404 = () => false,
  touch = false,
  reportId = latestReport,
) {
  const page = await browser.newPage({
    storageState: readReport(reportId),
    viewport: { width, height: 900 },
    locale: 'zh-CN',
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: 'reduce',
  })
  // Motion tests should exercise the same rendering budget on small CI workers.
  // The low-end device and cross-tab test creates its own context below.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8, configurable: true })
    Object.defineProperty(navigator, 'deviceMemory', { value: 8, configurable: true })
  })
  const requests = []
  const errors = []
  page.setDefaultTimeout(7000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (res) => {
    if (res.status() === 404 && !expected404(new URL(res.url()).pathname)) errors.push(res.url())
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy|Uncaught/.test(msg.text())) errors.push(msg.text())
  })
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await page.route('**/*', mockBackend(base, requests))
  await configure?.(page)
  const response = await page.goto(base + path)
  assert.equal(response.status(), 200)
  return { page, requests, response }
}

const homeBoards = ['rankings', 'site-rankings', 'donations']
const boardSwitch = (page, id) => page.locator(`.home-boards #${id} button[aria-expanded]`).first()

async function waitForSection(page, name) {
  const board = name === 'share-card' ? 'rankings' : name
  if (homeBoards.includes(board)) {
    await page.locator(`main[data-section="top"] #${board} button[aria-expanded=true]`).first().waitFor()
  } else await page.locator('main[data-section="' + name + '"]').waitFor()
}

async function openSection(page, name) {
  await page.evaluate((id) => {
    location.hash = id
  }, name)
  await waitForSection(page, name)
}

async function openDirectoryLink(page, name) {
  await page.locator('.workspace-primary button:visible, .workspace-menu:visible').first().click()
  await page.locator(`#site-panel a[href^="#${name}"]`).click()
}

test('workspace defers inactive tools and handles the legacy search link on first use', async (t) => {
  const scripts = []
  const { page } = await visit(t, '/?lang=zh', 1440, (p) => {
    p.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname)
    })
  })
  await page.locator('#proof-progress').waitFor()
  const tool = /\/assets\/(?:Library|Research|ResearchMap|Records|TaskStatus)-/
  assert.deepEqual(
    scripts.filter((name) => tool.test(name)),
    [],
  )
  await page.goto(base + '/?lang=zh#lemma-search')
  await page.locator('#lemma-search:focus').waitFor()
  assert.ok(scripts.some((name) => name.includes('/Library-')))
  assert.ok(!scripts.some((name) => name.includes('/ResearchMap-')))
})

test('data saver skips idle and link preloads but still opens the research map on demand', async (t) => {
  const scripts = []
  const { page, requests } = await visit(t, '/?lang=zh#updates', 1280, async (p) => {
    await p.clock.install()
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { value: { saveData: true } })
    })
    p.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname)
    })
  })
  await page.locator('#story-news-title').waitFor()
  await page.locator('.workspace-primary button').click()
  const map = page.locator('#site-panel a[href="#lemmas"]')
  await map.hover()
  await page.locator('#site-panel a[href="#rankings"]').focus()
  // Run the idle warm-up window on the virtual clock while the menu is still open.
  await page.clock.runFor(3000)
  const inactive =
    /\/assets\/(?:GoldbachPrelude|Library|Research|ResearchMap|Records|TaskStatus|Rankings|Donations)-/
  assert.deepEqual(
    scripts.filter((name) => inactive.test(name)),
    [],
  )
  const feeds = [
    '/api/overview',
    '/api/rankings',
    '/api/frontend/donations',
    '/api/share-card',
    '/api/task',
    '/api/task-page',
    '/api/v1/hard-flags/my-permission',
  ]
  assert.deepEqual(
    requests.map((url) => url.pathname).filter((path) => feeds.includes(path)),
    [],
  )
  await map.click()
  await page.locator('[data-track=prime]').first().waitFor()
  assert.ok(scripts.some((name) => name.includes('/ResearchMap-')))
  assert.ok(requests.some((url) => url.pathname === '/api/overview'))
})

test('workspace separates existing work from permission to join in parallel', async (t) => {
  const gaps = [
    { ...task, id: 'shared', assignment: 'working', parallel: true, proved: false },
    { ...task, id: 'exclusive', assignment: 'working', parallel: false, proved: false },
    { ...task, id: 'closed', assignment: 'working', parallel: true, claims_closed: true, proved: false },
  ]
  const { page } = await visit(t, '/?lang=zh#library?q=prime', 375, (p) =>
    p.route('**/api/task-page?*', (route) => route.fulfill({ json: { gaps, page: 1, total: 3 } })),
  )
  await page.getByRole('button', { name: '仅看可领取', exact: true }).waitFor()
  await page.getByText('共 3 条引理').waitFor()
  const rows = page.locator('#lemma-rows tr')
  assert.match(await rows.first().innerText(), /已领取\s*可并行领取/)
  assert.equal(await rows.locator('.parallel-claim').count(), 1)
  assert.ok((await rows.first().locator('td').first().boundingBox()).width > 280)
})

test('workspace remembers a filtered library, supports browser history and keeps tabs in view', async (t) => {
  const { page } = await visit(t, '/?lang=zh#library')
  const q = page.locator('#lemma-search')
  const state = page.locator('#lemma-state')
  const ready = page.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === 'prime + q')
  await q.fill('prime + q')
  await ready
  await state.selectOption('available')
  await page.locator('#lemma-rarity').selectOption('SSR')
  await page.locator('.statement-link').click()
  await page.locator('#lemma-detail[open] h3').waitFor()
  const detailURL = page.url()
  assert.equal(new URLSearchParams(new URL(detailURL).hash.split('?')[1]).get('lemma'), task.id)
  await page.goBack()
  await page.locator('#lemma-detail').waitFor({ state: 'hidden' })
  assert.equal(await q.inputValue(), 'prime + q')
  assert.equal(await state.inputValue(), 'available')
  assert.equal(await page.locator('#lemma-rarity').inputValue(), 'SSR')
  await page.goForward()
  await page.locator('#lemma-detail[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.waitForURL((url) => url.hash.endsWith('&rarity=SSR'))
  await page.locator('#lemma-next').click()
  await page.locator('#lemma-rows').getByText('L-page-two').waitFor()
  const listURL = page.url()
  await page.locator('.workspace-tabs').getByRole('link', { name: '引理库' }).click()
  assert.equal(page.url(), listURL)
  await openDirectoryLink(page, 'library')
  assert.equal(page.url(), listURL)
  await openDirectoryLink(page, 'updates')
  await page.locator('#story-news-title').waitFor()
  assert.equal(await q.count(), 0)
  await openDirectoryLink(page, 'library')
  await page.waitForURL(listURL)
  await page.reload()
  await page.locator('#lemma-rows').getByText('L-page-two').waitFor()
  assert.equal(await q.inputValue(), 'prime + q')
  assert.equal(await state.inputValue(), 'available')
  assert.equal(await page.locator('#lemma-rarity').inputValue(), 'SSR')
  await page.getByRole('button', { name: '清除筛选' }).click()
  assert.equal(await page.locator('#lemma-rarity').inputValue(), 'all')
  await page.waitForURL((url) => url.hash === '#library')
  await page.locator('.workspace-tabs a[href="#lemmas"]').click()
  await page.locator('[data-track=prime]').waitFor()
  for (const selector of [
    '.workspace-tabs a[href="#library"]',
    '#join',
    '.workspace-tabs a[href="#groups"]',
  ]) {
    if (selector === '#join') await openDirectoryLink(page, 'join')
    else await page.locator(selector).click()
    await settleLayout(page)
    const nav = await page.locator('.workspace-tabs').boundingBox()
    const header = await page.locator('.workspace-head').boundingBox()
    assert.ok(nav.y >= header.height - 2, 'local navigation obscured by the header: ' + selector)
  }
})

test('workspace finder takes keyboard and mobile visitors from nested pages to the main task', async (t) => {
  const { page, requests } = await visit(t, '/problems/?lang=zh', 390)
  const trigger = page.locator('.find-trigger')
  await trigger.focus()
  await page.keyboard.press('Control+k')
  const input = page.getByRole('combobox', { name: '查找引理或页面' })
  await input.waitFor()
  await input.press('ArrowDown')
  assert.equal(await page.locator('#find-results [aria-selected=true] strong').innerText(), '研究地图')
  await input.press('Escape')
  await page.locator('#site-panel').waitFor({ state: 'hidden' })
  assert.ok(await trigger.evaluate((el) => el === document.activeElement))
  await trigger.click()
  await input.fill(task.id)
  await page.locator('#find-results code').getByText(task.id).waitFor()
  assert.ok(requests.some((u) => u.pathname === '/api/task-page' && u.searchParams.get('q') === task.id))
  assert.ok(!requests.some((u) => u.pathname === '/problems/api/task-page'))
  await input.press('Enter')
  await page.locator('#lemma-detail[open] h3').waitFor()
  await page.keyboard.press('Escape')
  await page.waitForURL((url) => url.hash === '#library?q=' + task.id)
  assert.equal(await page.locator('#lemma-search').inputValue(), task.id)
  await trigger.click()
  await input.fill('核验日志')
  await input.press('Enter')
  await page.locator('main[data-section="records"] #records').waitFor()
  assert.equal(await page.locator('#site-panel[open]').count(), 0)
})

test('workspace opens old task URLs and can switch languages without losing the selected lemma', async (t) => {
  const { page } = await visit(t, '/?lang=zh&lemma=' + task.id)
  const detail = page.locator('#lemma-detail[open]')
  await detail.locator('h3').waitFor()
  await page.keyboard.press('Escape')
  await page.waitForURL((u) => !u.searchParams.has('lemma'))
  await page.locator('.statement-link').click()
  await detail.locator('h3').waitFor()
  const url = new URL(page.url())
  url.searchParams.set('lang', 'en')
  await page.goto(url.href)
  await detail.locator('h3').waitFor()
  await page.keyboard.press('Escape')
  await page.waitForURL((u) => u.hash === '#library')
  assert.equal(await page.locator('.workspace-tabs [aria-current]').innerText(), 'Lemma library')
  await page.locator('.workspace-actions .locale').click()
  await page.waitForURL((u) => u.hash === '#library' && u.searchParams.get('lang') === 'zh')
  assert.equal(await page.locator('#lemma-detail[open]').count(), 0)
})

test('workspace routes fit 320px, preserve a usable mobile directory, and do not poll while reading a report', async (t) => {
  const { page, requests } = await visit(t, '/?lang=en#updates', 320)
  await page.locator('#story-news-title').waitFor()
  assert.equal(requests.filter((r) => r.pathname === '/api/overview').length, 0)
  for (const key of [
    'research-story',
    'groups',
    'status',
    'join',
    'contribute',
    'rankings',
    'site-rankings',
    'donations',
    'partners',
    'community',
    'records',
    'library',
    'lemmas',
    'updates',
  ]) {
    await page.locator('.workspace-menu').click()
    const menu = page.locator('#site-panel[open]')
    assert.ok(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await menu.locator('a[href="#' + key + '"]').click()
    const homeBoard = homeBoards.includes(key)
    await waitForSection(page, key)
    // Wait for the requested module, not just the updated address and navigation.
    await page.locator('.workspace-view > .is-loading').waitFor({ state: 'detached' })
    await page.locator('main h1').first().waitFor({ state: 'attached' })
    await settleLayout(page)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      key + ' overflows',
    )
    assert.equal(await page.locator('main h1').count(), 1, key + ' needs a page title')
    if (!homeBoard) assert.equal(await page.locator('.workspace-tabs [aria-current=page]').count(), 1)
    assert.equal(await page.locator('#site-panel[open]').count(), 0)
  }
})

test('long lists keep the pager and footer below the screen while they load', async (t) => {
  for (const [section, pager, row] of [
    ['library', '.pagination', '#lemma-rows [data-task-row]'],
    ['records', '#records .pager-bar', '#verification-log [data-run]'],
  ]) {
    let release
    const held = new Promise((resolve) => {
      release = resolve
    })
    const { page } = await visit(t, '/?lang=zh#' + section, 1440, (page) =>
      page.route('**/api/**', async (route) => {
        await held
        await route.fallback()
      }),
    )
    await page.locator('.loading-rows').waitFor()
    for (const selector of [pager, '.workspace-foot'])
      assert.ok(
        (await page.locator(selector).first().boundingBox()).y >= 900,
        section + ' shows ' + selector + ' before its rows',
      )
    release()
    await page.locator(row).first().waitFor()
    assert.equal(await page.locator('.loading-rows').count(), 0)
  }
})

test('workspace home and proof instructions keep readable theme surfaces across views', async (t) => {
  const { page } = await visit(t, '/?lang=en', 1250)
  for (const [name, selectors] of [
    ['top', ['.prelude-viewport']],
    ['contribute', ['.contribute', '.prompt-box']],
  ]) {
    await openSection(page, name)
    for (const scheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.locator('html[data-theme="' + scheme + '"]').waitFor()
      await settleLayout(page)
      for (const selector of selectors) {
        const differences = await page.locator(selector).evaluate((el) => {
          const style = getComputedStyle(el)
          const brightness = (color) => {
            const [r, g, b] = color.match(/\d+/g).map(Number)
            return 0.299 * r + 0.587 * g + 0.114 * b
          }
          const readings = [brightness(style.backgroundColor) - brightness(style.color)]
          for (const scene of el.querySelectorAll('.prelude-scene')) {
            const paper = getComputedStyle(scene).backgroundColor
            const ink = getComputedStyle(scene.querySelector('h1, h2, blockquote')).color
            const background = paper === 'rgba(0, 0, 0, 0)' ? style.backgroundColor : paper
            readings.push(brightness(background) - brightness(ink))
          }
          return readings
        })
        if (name === 'top') assert.equal(differences.length, 7)
        assert.ok(
          differences.every((diff) => (scheme === 'light' ? diff > 100 : diff < -100)),
          selector + ' ' + scheme + ' ' + differences,
        )
      }
    }
  }
})

test('site and desk prompts copy distinct scopes and the leaderboard links to the localized directory', async (t) => {
  for (const [path, lang, slug, width] of [
    ['/', 'zh', 'goldbach', 1440],
    ['/problems/legendre/', 'en', 'legendre', 360],
  ]) {
    const { page } = await visit(t, path + '?lang=' + lang, width, (p) =>
      p.addInitScript(() => {
        window.copies = []
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: (value) => window.copies.push(value) },
        })
      }),
    )
    if (path === '/') {
      await page.locator('.prelude-actions .prelude-link').click()
      assert.equal(await page.locator('#stage-news-dialog').isVisible(), false)
    }
    const site = page.locator('#copy-site-prompt')
    const desk = page.locator('#copy-prompt')
    await site.waitFor()
    const left = await site.boundingBox()
    const right = await desk.boundingBox()
    assert.ok(
      (path === '/' ? right.x < left.x : left.x < right.x) &&
        Math.max(left.x + left.width, right.x + right.width) <= width,
    )
    assert.ok(Math.abs(left.y - right.y) < 1)
    await site.click()
    await desk.click()
    const copies = await page.evaluate(() => window.copies)
    assert.equal(copies.length, 2)
    for (const text of copies) {
      assert.ok(text.includes('import ResearchSupport.DeltaGln.NativeMain'))
      assert.ok(text.includes('https://ci.goldbach.tech/monitor/?tab=status'))
    }
    assert.ok(copies[0].includes('/problems/?lang=' + lang))
    assert.match(copies[0], /tasks --problem <desk>/)
    assert.ok(copies[0].includes('tasks --problem <desk> --limit 20 --include-challenges --sort points_desc'))
    assert.match(copies[0], /challenge_only=true/)
    assert.match(copies[0], /submit --gap ID --problem <desk>/)
    assert.ok(copies[1].includes('--problem ' + slug))
    assert.match(copies[0], /goldbach-cli skills show goldbach-cli/)
    assert.match(copies[0], /submit proof\.lean --gap ID --problem <desk> --dry-run/)
    if (path === '/') {
      assert.ok(
        copies[1].includes('tasks --problem goldbach --limit 20 --include-challenges --sort points_desc'),
      )
      assert.match(copies[1], /goldbach-cli status --gap ID --problem goldbach --wait/)
      assert.doesNotMatch(copies[1], /<desk>|goldbach_cli\.py/)
    }
    if (path === '/') await openSection(page, 'site-rankings')
    const seats = page.locator('#site-rankings .site-ranking-seats')
    await seats.getByText(lang === 'zh' ? '下一席位 #2' : 'Next seat #2').waitFor()
    const more = page.locator('#site-rankings .more-problems')
    assert.equal(await more.getAttribute('href'), '/problems/?lang=' + lang)
    await more.click()
    await page.waitForURL(base + '/problems/?lang=' + lang)
    await page
      .getByRole('heading', { name: lang === 'zh' ? '更多猜想' : 'Research problems', exact: true })
      .first()
      .waitFor()
  }
})

test('task impact shows direct credits and keeps pending attribution private', async (t) => {
  for (const settled of [true, false]) {
    const impact = {
      status: settled ? 'settled' : 'pending_author',
      base_points: 1000,
      contributor_count: settled ? 4 : 0,
      reason: 'private diagnostic',
      imports: [{ module: 'Research.A', handle: 'alice', status: 'eligible' }],
    }
    const { page } = await visit(t, '/problems/legendre/?lang=zh&lemma=' + task.id, 390, async (p) => {
      await p.route('**/api/task?*', (route) =>
        route.fulfill({ json: { ...task, proved: true, resolved: true } }),
      )
      await p.route('**/api/v1/tasks/' + task.id, (route) =>
        route.fulfill({ json: { id: task.id, impact: { ...impact, task_id: task.id } } }),
      )
    })
    const section = page.locator('#lemma-detail[open] .detail-impact')
    await section.waitFor()
    if (settled) {
      assert.match(await section.innerText(), /每人另得 250 影响分/)
      await section.locator('summary').click()
      assert.match(await section.innerText(), /Research.A · @alice · 已计入/)
    } else {
      assert.match(await section.innerText(), /影响分待结算/)
      assert.doesNotMatch(await section.textContent(), /alice|Research.A|private diagnostic|已计入/)
    }
  }
})

test('production build loads the bilingual desk, rankings, donation search, and log pages', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh')
  await page.locator('#count-published').getByText('25').waitFor()
  assert.equal(await page.locator('#proof-progress').getAttribute('value'), '10')
  for (const id of homeBoards)
    assert.equal(await boardSwitch(page, id).getAttribute('aria-expanded'), 'false')
  assert.equal(new URL(page.url()).hash, '')
  assert.equal(await page.locator('#rankings-list, #site-rankings-list, [data-donations-tab]').count(), 0)
  assert.equal(await page.locator('#lemmas, #records, #desk-activity').count(), 0)
  assert.ok(!requests.some((u) => ['/api/task-page', '/api/records'].includes(u.pathname)))
  await openDirectoryLink(page, 'lemmas')
  await page.locator('[data-track=prime]').waitFor()
  assert.equal(await page.locator('.prelude').count(), 0)
  await page.locator('[data-theme-toggle]').click()
  assert.equal(await page.evaluate(() => localStorage.getItem('goldbach-theme')), 'light')
  await openDirectoryLink(page, 'rankings')
  await waitForSection(page, 'rankings')
  await page.locator('.home-boards #rankings-list .ranking-row').first().waitFor()
  await page.locator('.rankings-rules summary').click()
  await page.locator('.rankings-rules .ranking-attribution').waitFor()
  await page.locator('.rankings-rules summary').click()
  await openSection(page, 'site-rankings')
  await page.locator('#site-rankings-list').getByText('@site-leader').waitFor()
  const impact = page.locator('#site-rankings-list .ranking-impact')
  assert.equal(await impact.innerText(), '影响分 12.5')
  await page.locator('#site-rankings .ranking-impact-method summary').click()
  assert.match(await page.locator('#site-rankings .ranking-impact-method').innerText(), /250 影响分/)
  const siteHeading = page.locator('#site-rankings .rankings-heading')
  assert.doesNotMatch(await siteHeading.innerText(), /位贡献者/)
  await page.locator('[data-site-mode=hour]').click()
  await page.locator('#site-rankings-list').getByText('@hour-leader').waitFor()
  assert.equal(await impact.innerText(), '影响分 0')
  assert.match(await siteHeading.innerText(), /已上榜 42 席/)
  assert.match(await siteHeading.innerText(), /下一席位 #43/)
  assert.doesNotMatch(await siteHeading.innerText(), /位贡献者/)
  await page.locator('[data-site-mode=agents]').click()
  await page.locator('#site-rankings .agent-ranking-row').getByText('Site Provider').waitFor()
  assert.equal(await page.locator('#site-rankings .ranking-impact-method').count(), 0)
  assert.match(await siteHeading.innerText(), /下一席位 #2/)
  await page.locator('#site-rankings .provider-toggle').click()
  await page.locator('#site-rankings .provider-models-list').getByText('Site Model A').waitFor()
  await page.locator('#site-rankings [data-agent-dimension=models]').click()
  await page.locator('#site-rankings .agent-ranking-row').getByText('Site Model A').waitFor()
  await page.locator('#site-rankings [data-agent-dimension=harnesses]').click()
  await page.locator('#site-rankings .agent-ranking-row').getByText('Codex').waitFor()
  assert.ok(
    requests.some(
      (url) =>
        url.pathname === '/api/rankings' &&
        url.searchParams.get('scope') === 'site' &&
        url.searchParams.get('mode') === 'providers',
    ),
  )
  assert.ok(
    requests.some(
      (url) =>
        url.pathname === '/api/rankings' &&
        url.searchParams.get('scope') === 'site' &&
        url.searchParams.get('mode') === 'models',
    ),
  )
  assert.ok(
    requests.some(
      (url) =>
        url.pathname === '/api/rankings' &&
        url.searchParams.get('scope') === 'site' &&
        url.searchParams.get('mode') === 'harnesses',
    ),
  )
  await page.locator('[data-site-mode=all_time]').click()
  await page.locator('#site-rankings-list').getByText('@site-leader').waitFor()
  await openSection(page, 'rankings')
  await page.locator('[data-ranking-mode=agents]').click()
  await page.locator('.provider-toggle').click()
  await page.locator('.provider-models-list').getByText('Example Model').waitFor()
  await page.locator('[data-ranking-mode=all_time]').click()
  assert.match(await page.locator('#rankings-list').innerText(), /心跳保底/)
  assert.equal(await page.locator('#rankings-list .ranking-impact').innerText(), '影响分 0')
  await openSection(page, 'donations')
  await page.locator('.home-boards #donations [data-donations-tab=all][aria-pressed=true]').waitFor()
  await page.locator('[data-donations-tab=all]').click()
  await page.locator('#donations-q').fill('Example')
  await page.getByText('Example match').waitFor()
  assert.ok(
    requests.some(
      (url) => url.pathname === '/api/frontend/donations' && url.searchParams.get('q') === 'Example',
    ),
  )
  await page.locator('[data-donations-panel=all] .amount.hidden').getByText('Not public').waitFor()
  assert.ok(!requests.some((url) => url.pathname.startsWith('/_web/')))
  await openDirectoryLink(page, 'updates')
  await page.locator('.workspace-tabs a[href="#community"]').click()
  await page.locator('#activity-next').click()
  assert.equal(await page.locator('#desk-activity .activity-item').count(), 3)
  await page.locator('.workspace-tabs a[href="#records"]').click()
  await page.locator('#records').scrollIntoViewIfNeeded()
  const accepted = page.locator('[data-run="10/1"] a.evidence-link')
  assert.match(await accepted.getAttribute('href'), /\/actions\/runs\/10$/)
  await page.locator('#verification-log summary').click()
  await page
    .locator('.manifest pre')
    .getByText(/verified/)
    .waitFor()
  await page.locator('#record-next').click()
  await page.locator('[data-run="9/1"]').waitFor()
})

test('rejected runs show the exact attempt as plain text without leaving the desk', async (t) => {
  const run = { lemma_id: task.id, run_id: 1797403141032689, run_attempt: 2, verdict: 'REJECTED' }
  const diagnostic = "Support.lean: operator '%' must be surrounded by spaces\n<em>details</em>"
  const cursors = []
  let offline = true
  const { page } = await visit(t, '/problems/legendre/?lang=en#records', 390, (page) =>
    page.route('**/problems/legendre/api/records?**', (route) => {
      const params = new URL(route.request().url()).searchParams
      if (params.get('view') === 'summary') return route.fulfill({ json: { results: [run], total: 1 } })
      cursors.push(params.get('before'))
      if (offline) return route.fulfill({ status: 503, body: '' })
      const results = [
        { ...run, run_attempt: 1, diagnostic: 'Other attempt' },
        { ...run, run_id: 17, diagnostic: 'Other run' },
        { ...run, diagnostic },
      ]
      return route.fulfill({ json: { results } })
    }),
  )
  const view = page.locator('#verification-log').getByRole('button', { name: 'View run' })
  const dialog = page.locator('dialog.run-diagnostic[open]')
  await page.locator('#records').scrollIntoViewIfNeeded()
  await view.waitFor()
  assert.deepEqual(cursors, [])
  const url = page.url()
  await view.click()
  await dialog.locator('.load-error button').waitFor()
  offline = false
  await dialog.locator('.load-error button').click()
  assert.equal(await dialog.locator('pre').textContent(), diagnostic)
  assert.equal(page.url(), url)
  assert.deepEqual([...new Set(cursors)], ['1797403141032689-3'])
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const calls = cursors.length
  await view.click()
  assert.equal(await dialog.locator('pre').textContent(), diagnostic)
  assert.equal(cursors.length, calls)
})

test('rejected activity never shows the diagnostic of a neighbouring run', async (t) => {
  const event = { kind: 'rejected', lemma_id: task.id, run_id: 23, at: 1797139200 }
  const { page } = await visit(t, '/problems/legendre/?lang=zh#community', 1280, async (page) => {
    const desk = { ...overview.desk, activities: [event] }
    await page.route('**/api/overview?**', (route) => route.fulfill({ json: { ...overview, desk } }))
    await page.route('**/api/records?before=*', (route) => {
      const record = { lemma_id: task.id, run_id: 23, run_attempt: 1, verdict: 'REJECTED' }
      const results = [record, { ...record, run_id: 22, diagnostic: 'Different submission' }]
      return route.fulfill({ json: { results } })
    })
  })
  const view = page.locator('#desk-activity').getByRole('button', { name: '查看运行' })
  await view.click()
  const dialog = page.getByRole('dialog', { name: '拒绝原因' })
  await dialog.getByText(/没有公开的报错信息/).waitFor()
  assert.equal(await dialog.locator('pre').count(), 0)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await view.evaluate((button) => button === document.activeElement))
})

test('the prelude has a keyboard-accessible reduced-motion path and a working route on narrow screens', async (t) => {
  for (const [lang, width] of [
    ['zh', 320],
    ['en', 390],
  ]) {
    const { page } = await visit(t, '/?lang=' + lang, width)
    const hero = page.locator('.prelude')
    await hero.locator('h1').waitFor()
    assert.equal(await hero.evaluate((el) => el.offsetHeight === el.firstElementChild.offsetHeight), true)
    for (const i of [1, 2]) {
      await hero.locator('.prelude-nav button').nth(i).press('Enter')
      const frame = hero.locator('.prelude-history[aria-hidden=false]')
      await frame.locator('img').evaluate((img) => img.decode())
      assert.match(await frame.locator('h2').innerText(), i === 1 ? /华罗庚|Hua/ : /陈景润|Chen/)
      assert.ok(await frame.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    }
    await hero.locator('.prelude-nav button').nth(3).press('Enter')
    const quote = hero.locator('.reportage blockquote')
    await quote.waitFor()
    assert.match(await quote.innerText(), /他只知攀登/)
    assert.equal(await quote.locator('p').count(), 4)
    await hero.locator('.reportage-portrait img').evaluate((img) => img.decode())
    assert.equal(
      await hero.locator('.reportage-copy a').getAttribute('href'),
      await quote.getAttribute('cite'),
    )
    assert.equal(await hero.locator('.prelude-nav button').count(), 6)
    await hero.locator('.prelude-nav button').nth(4).press('Enter')
    const story = hero.locator('.verification-story')
    await story.waitFor()
    await story.locator('img').evaluate((img) => img.decode())
    assert.match(await story.locator('h2').innerText(), /AI/)
    assert.match(await story.innerText(), /git clone/)
    assert.match(await story.innerText(), /仍未解决|remains open/)
    assert.equal(await story.locator('a[href="#records"]').count(), 1)
    assert.equal(await story.locator('a[href*="view=papers"]').count(), 1)
    assert.ok(await story.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await hero.locator('.prelude-rail').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.match(await hero.locator('.conjecture-origin').textContent(), /1742/)
    assert.equal(
      await hero.locator('.hero-question').textContent(),
      lang === 'zh'
        ? '每个大于 2 的偶数，是否都可以拆成两个素数的和吗？'
        : 'Is every even > 2 a sum of two primes?',
    )
    assert.equal(
      await hero.locator('.conjecture-origin').textContent(),
      lang === 'zh'
        ? '1742 年，哥德巴赫把这个问题寄给欧拉。欧拉深信它是真的，却坦言自己无法证明。这个谜题，从此悬而未决。'
        : 'In 1742, Goldbach posed this puzzle to Euler. Euler believed it was true but could not prove it. It remains open.',
    )
    await hero.locator('.prelude-nav button').first().press('Enter')
    assert.equal(await hero.locator('.orbit-try,.prelude-sums,.even-picker').count(), 0)
    await hero.locator('.prelude-nav button').last().click()
    const link = hero.locator('.prelude-field-0')
    await link.waitFor()
    assert.equal(await link.getAttribute('href'), '#route=prime')
    assert.equal(await hero.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
    await link.click()
    await page.waitForURL((url) => url.hash === '#route=prime')
  }
})

test('the mobile join menu keeps prompts and participation instructions reachable', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 320)
  const open = page.locator('.workspace-menu')
  await open.click()
  const menu = page.locator('#site-panel[open]')
  const panel = await menu.boundingBox()
  const contentRight = await page.evaluate(() => document.body.getBoundingClientRect().right)
  assert.ok(panel.x > 0 && Math.abs(panel.x + panel.width - contentRight) < 2)
  assert.equal(panel.y, 0)
  assert.equal(panel.height, await page.evaluate(() => innerHeight))
  const links = menu.locator('.workspace-directory-top > a')
  assert.deepEqual(await links.allTextContents(), [
    '首页',
    '科研成果',
    '我的成果',
    '近期进展',
    '更多研究',
    '创意工坊',
    '实时判题',
  ])
  assert.ok(
    await links.evaluateAll((items) =>
      items.every((el, i) => !i || el.offsetTop >= items[i - 1].offsetTop + items[i - 1].offsetHeight),
    ),
  )
  assert.equal(await links.last().getAttribute('href'), 'https://ci.goldbach.tech/monitor/?tab=worker')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.ok(await open.evaluate((el) => el === document.activeElement))
  await open.click()
  await menu.getByRole('link', { name: '参与研究', exact: true }).click()
  await page.locator('main[data-section="join"]').waitFor()
  for (const id of ['copy-site-prompt', 'copy-prompt']) {
    const box = await page.locator('#' + id).boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.height > 35)
  }
  for (const id of ['prompt-help', 'participation']) {
    const summary = page.locator('#' + id + ' > summary')
    await summary.click()
    await page.locator('#' + id + '[open]').waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
    await summary.click()
    assert.equal(await page.locator('#' + id + '[open]').count(), 0)
  }
})

test('scrolling reveals the prelude in both directions and the map shortcut skips it', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1280, (p) =>
    p.emulateMedia({ reducedMotion: 'no-preference' }),
  )
  const stage = page.locator('.prelude-viewport')
  await stage.waitFor()
  const pause = stage.getByRole('button', { name: '暂停开场动画' })
  await pause.click()
  await stage.getByRole('button', { name: '继续开场动画' }).click()
  await pause.waitFor()
  let checkedWheel = false
  for (const [step, pos] of [
    [1, 0.28],
    [2, 0.46],
    [3, 0.63],
    [4, 0.8],
    [5, 0.97],
    [4, 0.8],
    [3, 0.63],
    [1, 0.28],
    [0, 0],
  ]) {
    await stage.evaluate((el, p) => {
      const parent = el.parentElement
      const y = window.scrollY + parent.getBoundingClientRect().top - parseFloat(getComputedStyle(el).top)
      window.scrollTo({ top: y + p * (parent.offsetHeight - el.offsetHeight), behavior: 'instant' })
    }, pos)
    await page.locator('.prelude-viewport[data-chapter="' + step + '"]').waitFor()
    assert.ok(
      await stage.evaluate(
        (el) => Math.abs(el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).top)) < 2,
      ),
    )
    if (step === 3 && !checkedWheel) {
      // Playwright's hover can scroll a sticky article into view again, racing the
      // wheel. Put the pointer on the visible quote without moving the document.
      const quote = stage.locator('.reportage-copy blockquote')
      const box = await quote.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      assert.ok(await quote.evaluate((el) => el.matches(':hover')))
      const start = await page.evaluate(() => scrollY)
      await page.mouse.wheel(0, 40)
      await page.waitForFunction((y) => scrollY > y, start)
      await page.mouse.wheel(0, -40)
      await page.waitForFunction((y) => Math.abs(scrollY - y) < 2, start)
      checkedWheel = true
    }
  }
  await stage.locator('.home-tools a[href="#lemmas"]').click()
  await page.waitForURL((url) => url.hash === '#lemmas')
  await page.locator('#lemmas').waitFor()
  await page.waitForFunction(() => document.querySelector('#lemmas').getBoundingClientRect().top < 200)
})

test('a new report opens once on arrival and remains available in both languages', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1440, undefined, undefined, false, '2118501979664274789')
  const dialog = page.locator('#stage-news-dialog')
  const latest = page.locator('#stage-results-news')
  const gallery = page.locator('.story-news-heading a')
  await page.locator('.prelude').waitFor()
  assert.equal(await page.locator('#story-title, #story-news-title, #community-title').count(), 0)
  const report = 'https://zhuanlan.zhihu.com/p/' + latestReport
  await dialog.waitFor()
  await page.locator('.prelude-news i').waitFor()
  assert.equal(await dialog.locator('time').getAttribute('datetime'), '2026-12-24')
  const title = await dialog.locator('h2').textContent()
  const summary = await dialog.locator('p').textContent()
  assert.equal(title, '接棒陶哲轩！一起来证明哥德巴赫猜想活动发布AI领域论文预印本《AI时代大规模协作数学》')
  assert.match(summary, /AI 助手.*Lean/)
  for (const [section, placement] of [
    [dialog, 'news_dialog'],
    [latest, 'story_discussion'],
  ]) {
    if (section === latest) {
      await dialog.getByText('查看近期进展').click()
      await page.waitForURL((url) => url.hash === '#stage-results-news')
      await page.waitForFunction(() => document.activeElement.id === 'stage-results-news')
      assert.equal(await gallery.getAttribute('href'), '/?view=papers&lang=zh')
      assert.equal(await page.locator('.story-news > li').first().getAttribute('id'), 'stage-results-news')
      assert.equal(await latest.locator('time').getAttribute('datetime'), '2026-12-24')
      assert.equal(await latest.locator('h4').textContent(), title)
      assert.equal(await latest.locator('p').textContent(), summary)
    }
    const link = section.locator('a[href^="https://zhuanlan.zhihu.com/p/"]')
    assert.equal(await link.getAttribute('href'), report)
    assert.equal(await link.getAttribute('data-placement-id'), placement)
    assert.equal(await link.getAttribute('data-destination-id'), 'p' + latestReport)
  }
  await page.waitForFunction(
    () => localStorage.getItem('goldbach.stage-news.zhihu-2119461558631789802') === '1',
  )
  await page.goto(base + '/?lang=en')
  await page.locator('.prelude-news').waitFor()
  assert.equal(await page.locator('.prelude-news i').count(), 0)
  assert.equal(await dialog.isVisible(), false)
  await page.locator('.prelude-news').click()
  await dialog.waitFor()
  assert.match(await dialog.locator('h2').innerText(), /Goldbach.*preprint/)
  assert.match(await dialog.locator('p').innerText(), /AI assistants.*Lean/)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.prelude-news').evaluate((el) => document.activeElement === el), true)
  await openDirectoryLink(page, 'updates')
  assert.match(await latest.locator('h4').innerText(), /Goldbach.*preprint/)
  assert.match(await latest.locator('p').innerText(), /AI assistants.*Lean/)
  assert.equal(await latest.getByRole('link', { name: /Read on Zhihu/ }).getAttribute('href'), report)
  await latest.getByRole('button', { name: 'More sources (1)' }).click()
  assert.equal(
    await latest.getByRole('link', { name: /lifesize/ }).getAttribute('href'),
    'https://www.zhihu.com/question/2119473587954508719/answer/2119477730517443636',
  )
  const lastReport = page.locator('.story-news > li').nth(1)
  assert.equal(await lastReport.locator('time').getAttribute('datetime'), '2026-12-22')
  assert.equal(
    await lastReport.getByRole('link').getAttribute('href'),
    'https://zhuanlan.zhihu.com/p/2118501979664274789',
  )
  const previous = page.locator('.story-news > li').nth(2)
  assert.equal(await previous.locator('time').getAttribute('datetime'), '2026-12-14')
  assert.equal(
    await previous.getByRole('link').getAttribute('href'),
    'https://zhuanlan.zhihu.com/p/2115910517739082842',
  )
  assert.equal(await previous.locator('h4').getAttribute('lang'), 'zh-CN')
  assert.match(await previous.locator('p').innerText(), /integer Skolem problem/)
})

test('recent results keep a compact, content-sized layout in both languages', async (t) => {
  for (const lang of ['en', 'zh']) {
    for (const width of [1440, 390]) {
      const { page } = await visit(t, `/?lang=${lang}#stage-results-news`, width)
      const items = page.locator('.story-news > li')
      await items.first().waitFor()
      await page.evaluate(() => document.fonts.ready)
      const rows = await items.evaluateAll((items) =>
        items.map((item) => {
          const box = (selector) => item.querySelector(selector).getBoundingClientRect().toJSON()
          return {
            row: item.getBoundingClientRect().toJSON(),
            date: box('time'),
            title: box('h4'),
            summary: box('p'),
            sources: box('.story-sources'),
          }
        }),
      )
      const context = `${lang} at ${width}px`
      for (const [index, { row, date, title, summary, sources }] of rows.entries()) {
        if (width === 1440) {
          assert.ok(
            date.right <= title.left && date.bottom > title.top,
            `date and title share a line: ${context}`,
          )
        } else {
          assert.ok(date.bottom <= title.top, `date stacks above the title: ${context}`)
        }
        assert.ok(
          title.bottom <= summary.top && summary.bottom <= sources.top,
          `content does not overlap: ${context}`,
        )
        assert.ok(sources.top - summary.bottom <= 8, `no excess space above actions: ${context}`)
        assert.ok(Math.min(date.top, title.top) - row.top <= 14, `compact top padding: ${context}`)
        assert.ok(row.bottom - sources.bottom <= 14, `compact bottom padding: ${context}`)
        if (index > 0) {
          assert.ok(row.top - rows[index - 1].row.bottom <= 1, `no card gaps: ${context}`)
        }
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
    }
  }
})

test('recent results keep supplemental sources accessible on a narrow screen', async (t) => {
  const { page } = await visit(t, '/?lang=en#stage-results-news', 390)
  const gallery = page.locator('.story-news-heading').getByRole('link', { name: 'Research Results' })
  assert.equal(await gallery.getAttribute('href'), '/?view=papers&lang=en')
  const items = page.locator('.story-news > li')
  await items.first().waitFor()
  assert.equal(await page.locator('#stage-news-dialog').isVisible(), false)
  assert.deepEqual(
    await items.evaluateAll((rows) => rows.map((row) => row.querySelectorAll('[popover] a').length)),
    [1, 0, 2, 9, 0, 2, 2, 1, 1],
  )
  const sources = items.nth(2).locator('[popover]')
  assert.equal(await sources.isVisible(), false)
  await items.nth(2).getByRole('button', { name: 'More sources (2)' }).click()
  await sources.waitFor()
  assert.equal(
    await sources.getByText('Independent reproduction report').getAttribute('href'),
    'https://github.com/OurGoldbachProofs/char2-twin-primes-goldbach/discussions/2',
  )
  await sources.getByRole('button', { name: 'Close' }).click()
  await sources.waitFor({ state: 'hidden' })
  await items.nth(3).getByRole('button', { name: 'More sources (9)' }).click()
  await items.nth(3).locator('[popover]').waitFor()
  await page.keyboard.press('Escape')
  await items.nth(3).locator('[popover]').waitFor({ state: 'hidden' })
})

test('map drill-down, lemma filters, pagination, detail and flag refresh', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas')
  await page.locator('[data-track=prime]').click()
  await page.locator('[data-track=prime] .enter-small').click()
  await page.locator('[data-row]').click()
  await page.locator('.detail-inline p').first().waitFor()
  assert.equal(new URL(page.url()).hash, '#route=prime')
  await page.locator('#back-overview').click()
  await page.locator('#rm-search').fill('prime')
  await page.locator('[data-result-gap] .battle-tier-SSR.is-compact').waitFor()
  await page.locator('.workspace-tabs a[href="#library"]').click()
  await page.locator('#lemma-next').click()
  await page.locator('#lemma-rows').getByText('L-page-two').waitFor()
  await page.locator('#lemma-search').fill('nothing')
  await page.locator('#lemma-rows').getByText('没有匹配的引理。').waitFor()
  await page.locator('#lemma-search').fill('prime')
  await page.locator('#lemma-state').selectOption('available')
  await page.locator('.statement-link').click()
  await page.locator('#lemma-detail-content h3 .katex').waitFor()
  assert.match(await page.locator('#lemma-detail-content pre').innerText(), /theorem/)
  await page.locator('.hard-flag-panel summary').click()
  await page.locator('.hard-flag-form input').first().fill('审核测试')
  await page.locator('input[name=model]').fill('human')
  await page.locator('.hard-flag-form button').click()
  await page.locator('.hard-flag-banner').getByText('审核测试').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#lemma-detail').waitFor({ state: 'hidden' })
})

function connectedRoutes(page) {
  const feeds = ['next-1', 'next-2', 'next-3', 'next-4']
  const tracks = [
    { ...overview.tracks[0], feeds },
    { id: 'start', title: 'Starting point', feeds: ['prime'] },
    ...feeds.map((id) => ({ id, title: id, feeds: [] })),
    { id: 'alone', title: 'Independent route', feeds: [] },
  ]
  const counts = Object.fromEntries(tracks.slice(1).map(({ id }) => [id, { grh: { verified: 1, total: 1 } }]))
  return page.route('**/api/overview?**', (route) =>
    route.fulfill({ json: { ...overview, tracks, route_counts: { ...overview.route_counts, ...counts } } }),
  )
}

test('a large atlas paints every star at 100% using only the shared structure and active language', async (t) => {
  for (const [lang, width] of [
    ['zh', 1440],
    ['en', 390],
  ]) {
    let fixture
    const { page } = await visit(t, '/?lang=' + lang + '#lemmas', width, async (p) => {
      await p.addInitScript(() => {
        const proto = CanvasRenderingContext2D.prototype
        const { clearRect, arc, drawImage } = proto
        proto.clearRect = function (...args) {
          if (this.canvas.stars || this.canvas.matches?.('.atlas-canvas')) this.canvas.stars = []
          return clearRect.apply(this, args)
        }
        // The plain map is kept, and copied back whole or as a faint ground.
        proto.drawImage = function (source, ...args) {
          const copies = source.stars?.map(([x, y, alpha, r]) => [x, y, alpha * this.globalAlpha, r])
          if (copies) this.canvas.stars = [...(this.canvas.stars ?? []), ...copies]
          return drawImage.call(this, source, ...args)
        }
        proto.arc = function (x, y, radius, ...args) {
          // Field outlines are stroked about a translated origin.
          if (x > 0 && y > 0) this.canvas.stars?.push([x, y, this.globalAlpha, radius])
          return arc.call(this, x, y, radius, ...args)
        }
      })
      fixture = await mockAtlas(p, { scale: 340 })
    })
    const { atlas, transfers } = fixture
    assert.ok(atlas.count > 9000)
    const canvas = page.locator('canvas.atlas-canvas[data-lemmas="' + atlas.count + '"]')
    await canvas.waitFor()
    const { visible, smallest, largest } = await canvas.evaluate((el) => {
      const labels = [...document.querySelectorAll('.atlas-field')].map((b) => b.getBoundingClientRect())
      const frame = el.getBoundingClientRect()
      const stars = new Set()
      for (const [x, y] of el.stars) {
        const px = frame.left + x,
          py = frame.top + y
        if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue
        if (labels.some((r) => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom)) continue
        stars.add(x + ',' + y)
      }
      const diameters = el.stars.map(([, , , radius]) => 2 * radius)
      return { visible: stars.size, smallest: Math.min(...diameters), largest: Math.max(...diameters) }
    })
    // The fixture has a single shared external reference.
    assert.equal(visible, atlas.count + 1)
    // Original diameter range, including isolated lemmas in the dark theme.
    assert.ok(smallest >= 2 * 0.51 * 0.8 * 0.76)
    assert.ok(largest <= 2 * 2.1 * (0.8 + 22 / 52))
    const label = page.locator('.atlas-field[data-sector=foundation]')
    const bright = () => canvas.evaluate((el) => el.stars.filter(([, , alpha]) => alpha > 0.2).length)
    if (lang === 'zh') await label.hover()
    else await label.focus()
    assert.equal(await bright(), fixture.rows.filter((n) => n.program === 'foundation').length)
    if (lang === 'zh') await page.mouse.move(0, 0)
    else await label.blur()
    assert.equal(await bright(), visible)
    await label.click()
    const scale = async () => parseFloat(await page.locator('.atlas-scale').textContent())
    const fieldZoom = await scale()
    assert.ok(fieldZoom > 100)
    const route = page.locator('.atlas-route[data-sector=foundation][data-route=prime]')
    await route.waitFor()
    assert.equal(await route.isEnabled(), true)
    await route.focus()
    assert.match(await route.getAttribute('title'), /3,400/)
    await page.keyboard.press('Enter')
    assert.ok((await scale()) > fieldZoom)
    assert.ok(await route.isDisabled())
    await page.getByRole('button', { name: lang === 'zh' ? '回到全图' : 'Reset atlas' }).click()
    assert.equal(await page.locator('.atlas-route').count(), 0)
    assert.deepEqual(transfers.sort(), [atlas.core, atlas[lang]].sort())
  }
})

test('live atlas uses CDN data and updates a pinned verdict when totals are unchanged', async (t) => {
  let fixture
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.clock.install()
    fixture = await mockAtlas(p)
  })
  const { atlas, transfers } = fixture
  await page.locator('canvas.atlas-canvas[data-lemmas="27"]').waitFor()
  await page.locator('#rm-search').fill(task.id)
  await page.locator(`button[data-lemma-id="${task.id}"]`).click()
  await page.locator('.atlas-detail [data-status=rest]').waitFor()
  // Swap the first proof with the selected lemma at index 5.
  const proofs = Buffer.from(atlas.proofs, 'base64')
  proofs[0] ^= 1 | (1 << 5)
  atlas.proofs = proofs.toString('base64')
  await page.clock.fastForward(121000)
  await page.locator('.atlas-detail [data-status=proved]').waitFor()
  assert.deepEqual(transfers.sort(), [atlas.core, atlas.zh].sort())
})

async function advanceOverview(page, delay) {
  const received = page.waitForResponse('**/api/overview?**')
  await page.clock.fastForward(delay)
  await received
  await settleLayout(page)
}

test('returning to a tab keeps the atlas interactive across cached origin-only overviews', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.clock.install()
    await mockAtlas(p)
  })
  const canvas = await page.locator('.atlas-canvas[data-lemmas="27"]').elementHandle()
  const { response, atlas, transfers } = await mockAtlas(page, { descriptor: 'atlas_origin', goal: true })
  response.catalogue_revision = 'catalogue-2'
  const counts = response.route_counts
  delete response.route_counts
  await page.clock.fastForward(31000)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  await page.locator('.atlas[data-updating=true]').waitFor()
  await page.locator('#rm-search').fill(task.id)
  await page.locator(`button[data-lemma-id="${task.id}"]`).click()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  const scale = await page.locator('.atlas-scale').textContent()
  // The edge can return both a cache hit and one stale response while updating.
  for (const delay of [12000, 35000]) {
    await advanceOverview(page, delay)
    assert.ok(await canvas.isVisible())
    assert.equal(await canvas.getAttribute('data-lemmas'), '27')
    assert.equal(await page.locator('.atlas-loading').count(), 0)
    assert.deepEqual(transfers, [])
  }
  delete response.atlas_origin
  response.route_counts = counts
  response.atlas = atlas
  await advanceOverview(page, 12000)
  await page.locator('.atlas[data-updating=false] .atlas-canvas[data-lemmas="28"]').waitFor()
  assert.ok(await canvas.isVisible())
  assert.equal(await page.locator('.atlas-detail code').textContent(), task.id)
  assert.equal(await page.locator('.atlas-scale').textContent(), scale)
  assert.deepEqual(transfers.sort(), [atlas.core, atlas.zh].sort())
})

test('polling keeps the last atlas through missing and delta-only publications and limits retries', async (t) => {
  let fixture
  const { page } = await visit(t, '/?lang=zh#lemmas', 390, async (p) => {
    await p.clock.install()
    fixture = await mockAtlas(p)
  })
  const canvas = await page.locator('.atlas-canvas[data-lemmas="27"]').elementHandle()
  await page.getByRole('button', { name: '全屏查看' }).click()
  let polls = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/overview') polls++
  })
  delete fixture.response.atlas
  await page.clock.fastForward(121000)
  await page.locator('[data-full=true] .atlas[data-updating=true]').waitFor()
  await page.getByRole('button', { name: '退出全屏' }).click()
  await page.locator('[data-full=false] .atlas-canvas').waitFor()
  await mockAtlas(page, { descriptor: 'atlas_delta', goal: true })
  for (const delay of [12000, 35000, 12000]) {
    await advanceOverview(page, delay)
    assert.ok(await canvas.isVisible())
    assert.equal(await canvas.getAttribute('data-lemmas'), '27')
    assert.equal(await page.locator('.atlas-loading').count(), 0)
  }
  await page.clock.fastForward(45000)
  assert.equal(polls, 4)
  assert.equal(fixture.transfers.length, 2)
  await mockAtlas(page, { goal: true })
  await advanceOverview(page, 121000)
  await page.locator('.atlas[data-updating=false] .atlas-canvas[data-lemmas="28"]').waitFor()
  assert.equal(polls, 5)
  assert.ok(await canvas.isVisible())
})

test('a corrupt CDN layer retries on the next overview and swaps in place with the latest selection and zoom', async (t) => {
  let original
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.clock.install()
    original = await mockAtlas(p)
  })
  const canvas = await page.locator('.atlas-canvas[data-lemmas="27"]').elementHandle()
  await page.locator('#rm-search').fill(task.id)
  await page.locator(`button[data-lemma-id="${task.id}"]`).click()
  const { atlas, transfers } = await mockAtlas(page, { goal: true })
  const layer = '**/' + atlas.zh + '.gz'
  await page.route(
    layer,
    (route) => route.fulfill({ body: 'invalid layer', headers: { 'access-control-allow-origin': '*' } }),
    { times: 1 },
  )
  const failed = page.waitForResponse(layer)
  await page.clock.fastForward(121000)
  await (await failed).finished()
  await settleLayout(page)
  assert.ok(await canvas.isVisible())
  assert.equal(await canvas.getAttribute('data-lemmas'), '27')
  assert.equal(await page.locator('.atlas-detail code').textContent(), task.id)
  assert.deepEqual(transfers.slice().sort(), [atlas.core, atlas.zh].sort())

  // Hold the verified replacement while the reader navigates on the old graph.
  const gate = Promise.withResolvers()
  await page.route(
    layer,
    async (route) => {
      await gate.promise
      await route.fallback()
    },
    { times: 1 },
  )
  let scale, selected
  try {
    const retry = page.waitForRequest(layer)
    await page.clock.fastForward(121000)
    await retry
    await page.locator('.atlas[data-updating=true] .atlas-canvas[data-lemmas="27"]').waitFor()
    assert.equal(await page.locator('.atlas-loading').count(), 0)
    selected = original.rows.find((n) => n.id === task.id).parents[0]
    await page.locator(`.atlas-relations.input button[title="${selected}"]`).click()
    const previous = await page.locator('.atlas-scale').textContent()
    await page.getByRole('button', { name: '放大', exact: true }).click()
    scale = await page.locator('.atlas-scale').textContent()
    assert.ok(parseFloat(scale) > parseFloat(previous))
  } finally {
    gate.resolve()
  }
  await page.locator('.atlas[data-updating=false] .atlas-canvas[data-lemmas="28"]').waitFor()
  assert.ok(await canvas.isVisible())
  assert.equal(await page.locator('.atlas-detail code').textContent(), selected)
  assert.equal(await page.locator('.atlas-scale').textContent(), scale)
  assert.deepEqual(transfers.slice(2), [atlas.zh])

  // A withdrawn pin should stay cleared even if that lemma returns later.
  await page.locator('.atlas-goal').click()
  assert.equal(await page.locator('.atlas-detail code').textContent(), 'main-goal')
  await page.route('**/api/overview?**', (route) => route.fulfill({ json: original.response }), { times: 1 })
  for (const size of [27, 28]) {
    await advanceOverview(page, 121000)
    await page.locator(`.atlas-canvas[data-lemmas="${size}"]`).waitFor()
    assert.equal(await page.locator('.atlas-detail').count(), 0)
    assert.ok(await canvas.isVisible())
  }
})

test('the next successful overview can retry the same failed atlas patch exactly once', async (t) => {
  let fixture
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.clock.install()
    fixture = await mockAtlas(p, { descriptor: 'atlas_delta' })
    await p.route('**/api/atlas-delta?**', (route) => route.fulfill({ status: 503 }), { times: 1 })
  })
  await page.locator('.atlas-loading[role=alert]').waitFor()
  const delta = '/api/atlas-delta?sha256=' + fixture.atlas.delta
  await page.clock.fastForward(25000)
  assert.deepEqual(fixture.transfers.slice(2), [delta])
  await page.clock.fastForward(100000)
  await page.locator('.atlas-canvas').waitFor()
  assert.deepEqual(fixture.transfers.slice(2), [delta, delta])
})

test('a missing CDN descriptor or an origin-only receipt never starts a map download', async (t) => {
  for (const descriptor of [null, 'atlas_origin']) {
    let fixture
    const { page } = await visit(t, '/?lang=zh#lemmas', 390, async (p) => {
      fixture = await mockAtlas(p, { descriptor })
    })
    await page.locator('.atlas-loading').filter({ hasText: '地图' }).waitFor()
    assert.equal(await page.locator('canvas.atlas-canvas').count(), 0)
    assert.deepEqual(fixture.transfers, [])
  }
})

test('a partial CDN outage shows an error and manual retry stays on the CDN', async (t) => {
  let fixture
  const { page } = await visit(t, '/?lang=zh#lemmas', 390, async (p) => {
    await p.clock.install()
    fixture = await mockAtlas(p)
    await p.route(
      '**/' + fixture.atlas.zh + '.gz',
      (route) => route.fulfill({ status: 502, headers: { 'access-control-allow-origin': '*' } }),
      { times: 1 },
    )
  })
  const { atlas, transfers } = fixture
  const failure = page.locator('.atlas-loading').filter({ hasText: '地图' })
  const retry = failure.getByRole('button', { name: '重试' })
  await retry.waitFor()
  await page.clock.fastForward(5000)
  assert.equal(await page.locator('canvas.atlas-canvas').count(), 0)
  assert.deepEqual(transfers.sort(), [atlas.core, atlas.zh].sort())
  await retry.click()
  await page.locator('canvas.atlas-canvas[data-lemmas="27"]').waitFor()
  assert.deepEqual(transfers.sort(), [atlas.core, atlas.zh, atlas.zh].sort())
})

test('only a verified CDN baseline permits one request for the advertised atlas delta', async (t) => {
  let fixture
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    fixture = await mockAtlas(p, { descriptor: 'atlas_delta' })
    // A 200 response with the wrong hash is not a usable baseline.
    await p.route(
      '**/' + fixture.atlas.zh + '.gz',
      (route) =>
        route.fulfill({
          body: 'invalid layer',
          contentType: 'application/octet-stream',
          headers: { 'access-control-allow-origin': '*' },
        }),
      { times: 1 },
    )
  })
  const { atlas, rows, transfers } = fixture
  const retry = page
    .locator('.atlas-loading')
    .filter({ hasText: '地图' })
    .getByRole('button', { name: '重试' })
  await retry.waitFor()
  assert.deepEqual(transfers.slice().sort(), [atlas.core, atlas.zh].sort())
  await retry.click()
  await page.locator('canvas.atlas-canvas[data-lemmas="27"]').waitFor()
  await page.locator('#rm-search').fill('新增引理')
  await page.locator(`button[data-lemma-id="${rows.at(-1).id}"]`).waitFor()
  assert.deepEqual(transfers.slice(2), [atlas.zh, '/api/atlas-delta?sha256=' + atlas.delta])
})

test('Goldbach opens the complete lemma atlas and lets readers inspect a lemma in place', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh#lemmas', 1440, mockAtlas)
  const atlas = page.locator('canvas.atlas-canvas[data-lemmas="27"]')
  await atlas.waitFor()
  const tab = page.locator('.rm-views').getByRole('button', { name: '引理全图' })
  assert.equal(await tab.getAttribute('aria-pressed'), 'true')
  assert.equal(await atlas.getAttribute('data-edges'), '3')
  assert.equal(await page.locator('.rm-visual').getAttribute('data-motion'), 'false')
  const links = page.getByRole('button', { name: '依赖连线', exact: true })
  assert.equal(await links.getAttribute('aria-pressed'), 'true')
  await links.click()
  assert.equal(await links.getAttribute('aria-pressed'), 'false')
  await links.click()
  assert.equal(await links.getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await page.waitForFunction(() => parseFloat(document.querySelector('.atlas-scale')?.textContent) > 100)
  await page.locator('#rm-search').fill(task.id)
  await page.locator(`button[data-lemma-id="${task.id}"]`).click()
  const detail = page.locator('.atlas-detail')
  await detail.waitFor()
  assert.equal(new URL(page.url()).hash, '#lemmas')
  assert.equal(await atlas.isVisible(), true)
  assert.ok(!requests.some((url) => url.pathname === '/api/task'))
  await detail.getByRole('button', { name: '查看详情' }).click()
  await page.locator('#lemma-detail[open] .detail-identity').getByText(task.id, { exact: true }).waitFor()
  assert.ok(requests.some((url) => url.pathname === '/api/task' && url.searchParams.get('lemma') === task.id))
  await page.keyboard.press('Escape')
  await page.locator('#lemma-detail').waitFor({ state: 'hidden' })
  await detail.getByRole('button', { name: '关闭引理' }).click()
  await detail.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 375, height: 800 })
  const expand = page.getByRole('button', { name: '全屏查看' })
  await expand.click()
  await expand.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
  await page.keyboard.press('Escape')
  await expand.waitFor()
  // The fullscreen button can change before the mobile canvas regains its size.
  await atlas.waitFor({ state: 'visible' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
})

// Let the browser apply media query changes and the resulting resize/paint.
// A suspended renderer must not hold the entire shard until the CI job timeout.
const settleLayout = (page) =>
  page.waitForFunction(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))),
  )
// Rows and panels keep moving for up to half a second while they arrive.
const settleMotion = (page) =>
  page.waitForFunction(
    () =>
      !document
        .getAnimations()
        .some(
          (a) =>
            a.playState === 'running' &&
            a.timeline === document.timeline &&
            a.effect.getComputedTiming().iterations !== Infinity,
        ),
  )

test('theme changes repaint the atlas in place and keep the focused lemma and zoom', async (t) => {
  let fixture
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.emulateMedia({ colorScheme: 'light' })
    fixture = await mockAtlas(p)
  })
  const canvas = page.locator('canvas.atlas-canvas')
  await canvas.waitFor()
  await page.locator('#rm-search').fill(task.id)
  await page.locator(`button[data-lemma-id="${task.id}"]`).click()
  await page.locator('.atlas-detail').waitFor()
  const scale = await page.locator('.atlas-scale').innerText()
  const appearance = async (mode) => {
    await page.locator(`html[data-theme="${mode}"]`).waitFor()
    await page.locator(`.atlas[data-sky="${mode === 'dark' ? 'night' : 'paper'}"]`).waitFor()
    await settleLayout(page)
    assert.equal(await page.locator('.atlas-detail code').innerText(), task.id)
    assert.equal(await page.locator('.atlas-scale').innerText(), scale)
    const { surfaces, marker, painted } = await canvas.evaluate((el) => {
      const panels = ['.atlas-detail', '.atlas-header', '.workspace-head', '.workspace-tabs']
      // A translucent masthead can be serialized as color(srgb …), not just rgb().
      const sample = document.createElement('canvas').getContext('2d')
      const brightness = (color) => {
        sample.clearRect(0, 0, 1, 1)
        sample.fillStyle = color
        sample.fillRect(0, 0, 1, 1)
        const [r, g, b] = sample.getImageData(0, 0, 1, 1).data
        return 0.299 * r + 0.587 * g + 0.114 * b
      }
      const surfaces = panels.map((selector) => {
        const css = getComputedStyle(document.querySelector(selector))
        return brightness(css.backgroundColor) - brightness(css.color)
      })
      // The selected, unproved lemma must be drawn in the legend's colour.
      const key = document.querySelector('.atlas-key [data-status=rest]')
      const marker = getComputedStyle(key, '::before').backgroundColor
      const [r, g, b] = marker.match(/\d+/g).map(Number)
      const ctx = el.getContext('2d')
      const pixels = ctx.getImageData(0, 0, el.width, el.height).data
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] === 255 && pixels[i] === r && pixels[i + 1] === g && pixels[i + 2] === b)
          return { surfaces, marker, painted: true }
      }
      return { surfaces, marker, painted: false }
    })
    assert.ok(painted, `Missing ${marker} node after switching to ${mode}`)
    assert.ok(
      surfaces.every((diff) => (mode === 'light' ? diff > 100 : diff < -100)),
      mode + ' ' + surfaces,
    )
    return marker
  }
  const light = await appearance('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  const dark = await appearance('dark')
  assert.notEqual(dark, light)
  await page.locator('[data-theme-toggle]').click()
  assert.equal(await appearance('light'), light)
  assert.equal(fixture.transfers.length, 2)
})

async function layoutForCanvas(canvas, rows) {
  const programs = new Map(rows.map(({ program }) => [program, program]))
  const graph = atlasGraph(rows, programs, new Map())
  const [width, height] = await canvas.evaluate((el) => [el.clientWidth, el.clientHeight])
  return atlasLayout(graph, width, height)
}

test('hover shows both directions through indirect lemma dependencies even with reduced motion', async (t) => {
  let rows
  const { page, requests } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    rows = (await mockAtlas(p)).rows
  })
  const canvas = page.locator('canvas.atlas-canvas')
  await canvas.waitFor()
  assert.equal(await page.locator('.rm-visual').getAttribute('data-motion'), 'false')
  const { graph } = await layoutForCanvas(canvas, rows)
  const point = (id) => {
    const { x, y } = graph.byId.get(id)
    return { x, y }
  }
  const hover = async (id) => {
    await canvas.hover({ position: point(id) })
    const preview = page.locator(`.atlas-tooltip[data-hover-id="${id}"]`)
    await preview.waitFor()
    return preview
  }

  // External premise → core lemma → hovered lemma → target.
  const preview = await hover('L-extra-grh-0')
  assert.match(await preview.locator('.atlas-tooltip-tag').innerText(), /黎曼猜想与素数分布/)
  assert.equal(await preview.locator('animateTransform').count(), 0)
  assert.equal(await preview.getAttribute('data-upstream'), '2')
  assert.equal(await preview.getAttribute('data-downstream'), '1')
  const endpoints = ['L-twin-primes-external', 'L-__core-foundation-0', task.id]
  const lit = await page.locator('canvas.atlas-motion').evaluate((layer, points) => {
    const ctx = layer.getContext('2d')
    return points.map(({ x, y }) => {
      const px = Math.round((x * layer.width) / layer.clientWidth)
      const py = Math.round((y * layer.height) / layer.clientHeight)
      const { data } = ctx.getImageData(px - 8, py - 8, 17, 17)
      // Look for a coloured marker, not the pale or dark wash behind it.
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - data[i + 2]) > 70) return true
      }
      return false
    })
  }, endpoints.map(point))
  assert.deepEqual(lit, [true, true, true])
  await page.mouse.move(0, 0)
  await page.locator('.atlas-tooltip').waitFor({ state: 'hidden' })
  const isolated = await hover('L-prime-correlation-0')
  assert.match(await isolated.innerText(), /暂无依赖记录/)
  assert.equal(await isolated.getAttribute('data-upstream'), '0')
  assert.equal(await isolated.getAttribute('data-downstream'), '0')
  assert.equal(await page.locator('.atlas-detail').count(), 0)
  await page.getByRole('button', { name: '只看有路径' }).click()
  assert.match(await page.locator('.atlas-count').innerText(), /^3\s*条引理/)
  await page.getByRole('button', { name: '依赖连线' }).click()
  const linked = await hover('L-extra-grh-0')
  assert.equal(await linked.getAttribute('data-upstream'), '2')
  await canvas.hover({ position: point('L-prime-correlation-0') })
  await page.locator('.atlas-tooltip').waitFor({ state: 'hidden' })
  assert.ok(!requests.some((url) => url.pathname === '/api/task'))
})

test('one preview follows the pointer between lemmas, opens into the pinned panel and returns to the map', async (t) => {
  let rows
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    rows = (await mockAtlas(p)).rows
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const canvas = page.locator('canvas.atlas-canvas')
  await canvas.waitFor()
  await page.locator('.rm-visual[data-motion=true]').waitFor()
  await canvas.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await settleLayout(page)
  const { graph } = await layoutForCanvas(canvas, rows)
  // Scrolling closes a preview, and `canvas.hover()` may scroll. The mouse alone does not.
  const hover = async (id) => {
    const { x, y } = graph.byId.get(id)
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + x, box.y + y)
    await page.locator(`.atlas-callout[data-open] > [data-hover-id="${id}"]`).waitFor()
  }
  await hover('L-extra-grh-0')
  const side = await page.locator('.atlas-tooltip').getAttribute('data-side')
  await page.locator('.atlas-callout').evaluate((el) => {
    window.panel = { el, closings: 0 }
    new MutationObserver(() => (window.panel.closings += !('open' in el.dataset))).observe(el, {
      attributeFilter: ['data-open'],
    })
  })
  // The next lemma takes over the same open panel.
  const neighbour = rows.find(
    ({ id }) => id !== 'L-extra-grh-0' && graph.byId.get(id).linked && id !== 'main-goal',
  ).id
  await hover(neighbour)
  if ((await page.locator('.atlas-callout[data-open] > .atlas-tooltip').getAttribute('data-side')) === side)
    assert.deepEqual(await page.evaluate(() => [window.panel.closings, window.panel.el.isConnected]), [
      0,
      true,
    ])
  await page.waitForFunction(() => document.querySelectorAll('.atlas-card').length === 1)

  // It stays in the page until it is back at the lemma.
  await page.mouse.move(0, 0)
  const callout = page.locator('.atlas-callout')
  await page.locator('.atlas-callout:not([data-open])').waitFor({ state: 'attached' })
  await callout.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.atlas-ring').count(), 0)

  // The pinned panel starts exactly where the preview was.
  const right = rows.find(({ id }) => {
    const node = graph.byId.get(id)
    return node.linked && node.x < 380
  })
  await hover(right.id)
  const tooltip = page.locator('.atlas-callout[data-open] > .atlas-tooltip')
  assert.equal(await tooltip.getAttribute('data-side'), 'right')
  await tooltip.evaluate((el) => Promise.all(el.getAnimations().map((run) => run.finished)))
  await page.evaluate(() => {
    const box = (el) => {
      const { top, right, width, height } = el.getBoundingClientRect()
      return [top, right, width, height]
    }
    const before = box(document.querySelector('.atlas-callout[data-open] > .atlas-tooltip'))
    new MutationObserver((_, observer) => {
      const detail = document.querySelector('.atlas-detail')
      if (!detail) return
      observer.disconnect()
      window.handover = { before, after: box(detail), old: !!detail.querySelector('.atlas-card.is-leaving') }
    }).observe(document.querySelector('.atlas-plot'), { childList: true })
  })
  await page.mouse.down()
  await page.mouse.up()
  const detail = page.locator('.atlas-detail')
  await detail.waitFor()
  const { before, after, old } = await page.evaluate(() => window.handover)
  assert.equal(old, true)
  assert.ok(
    before.every((value, i) => Math.abs(value - after[i]) < 2),
    `The panel jumped from ${before} to ${after}`,
  )
  await page.waitForFunction(() => !document.querySelector('.atlas-card'))
  assert.equal(await detail.locator('code').textContent(), right.id)

  // Closing it plays once. What is leaving cannot be reached any more.
  await page.keyboard.press('Escape')
  const leaving = page.locator('.atlas-detail.is-leaving')
  await leaving.waitFor({ state: 'attached' })
  assert.equal(await leaving.evaluate((el) => el.inert), true)
  await detail.waitFor({ state: 'detached' })
  await page.locator('.atlas-field').first().waitFor()

  // The map is still on its way back to the overview when the pointer comes to rest.
  await page.locator('.atlas-buttons').getByRole('button', { name: '全屏查看' }).hover()
  await hover(neighbour)
  await canvas.dispatchEvent('dblclick', await page.evaluate(() => ({ clientX: 700, clientY: 500 })))
  await page.waitForFunction(() => document.querySelector('.atlas-scale').textContent !== '100%')
  await page.keyboard.press('Escape')
  // Escape interrupts the zoom immediately, but the return starts on the next frame.
  // Move during the return so the atlas rechecks the stationary pointer when it lands.
  await page.locator('.atlas-preview').waitFor()
  await hover(right.id)
  assert.equal(await page.locator('.atlas-scale').textContent(), '100%')

  // Without motion nothing lingers.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.rm-visual[data-motion=false]').waitFor()
  await page.mouse.down()
  await page.mouse.up()
  await detail.waitFor()
  assert.equal(await detail.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  assert.equal(await page.locator('.atlas-tooltip').count(), 0)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.atlas-detail'))
})

// Without a goal star, only the dependency streams paint this layer.
function hasStreams() {
  const el = document.querySelector('.atlas-sparks')
  const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
  return pixels.some((v) => v !== 0)
}

test('pinning a lemma hides dependency streams until the reader returns to the atlas', async (t) => {
  let rows
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.clock.install()
    rows = (await mockAtlas(p)).rows
  })
  const canvas = page.locator('.atlas-canvas')
  await canvas.waitFor()
  const layout = await layoutForCanvas(canvas, rows)
  const node = layout.graph.byId.get('L-extra-grh-0')
  const position = { x: node.x, y: node.y }
  await canvas.hover({ position })
  const preview = page.locator('.atlas-tooltip')
  await preview.waitFor()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await preview.locator('.rm-flow animateTransform').first().waitFor({ state: 'attached' })
  await page.waitForFunction(hasStreams)

  await canvas.click({ position })
  assert.equal(await page.locator('.atlas-detail code').textContent(), node.id)
  await page.waitForFunction(
    () =>
      document.querySelector('.atlas-preview').hidden &&
      document.querySelector('.atlas-scale').textContent !== '100%',
  )
  await settleLayout(page)
  assert.equal(await page.evaluate(hasStreams), false)
  assert.equal(await page.locator('.atlas-detail .rm-flow').count(), 0)
  assert.ok(await page.locator('.atlas-detail .atlas-flow path').count())

  // Allow the hover delay to expire before clicking through to a neighbour.
  const { target } = fitFocus(layout, traceAtlas(node, true))
  const neighbour = node.input[0]
  const next = { x: target.applyX(neighbour.x), y: target.applyY(neighbour.y) }
  await canvas.hover({ position: next })
  await page.clock.fastForward(250)
  assert.equal(await preview.count(), 0)
  assert.equal(await page.evaluate(hasStreams), false)
  await canvas.click({ position: next })
  await page.locator('.atlas-detail code').getByText(neighbour.id, { exact: true }).waitFor()
  assert.equal(await page.locator('.atlas-detail .rm-flow').count(), 0)

  await page.keyboard.press('Escape')
  await page.locator('.atlas-detail').waitFor({ state: 'hidden' })
  await page.waitForFunction(hasStreams)
  await canvas.hover({ position })
  await preview.locator('.rm-flow animateTransform').first().waitFor({ state: 'attached' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await preview.locator('.rm-flow').first().waitFor({ state: 'detached' })
  assert.ok(await preview.locator('.atlas-flow path').count())
})

test('the goal twinkles independently of links and stays visible with motion paused', async (t) => {
  let rows
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    rows = (await mockAtlas(p, { goal: true })).rows
  })
  const canvas = page.locator('.atlas-canvas')
  await canvas.waitFor()
  await page.locator('.rm-visual[data-motion=true]').waitFor()
  await page.getByRole('button', { name: '依赖连线', exact: true }).click()
  const { graph } = await layoutForCanvas(canvas, rows)
  const point = [graph.goal.x, graph.goal.y]
  // With the dependency layer switched off, only the goal can animate.
  await page.waitForFunction(([x, y]) => {
    const el = document.querySelector('.atlas-sparks')
    const ctx = el.getContext('2d')
    const alpha = ctx.getImageData((x * el.width) / el.clientWidth, (y * el.height) / el.clientHeight, 1, 1)
      .data[3]
    el.minimum = Math.min(el.minimum ?? 255, alpha)
    el.maximum = Math.max(el.maximum ?? 0, alpha)
    return el.maximum - el.minimum > 80
  }, point)
  await page.getByRole('button', { name: '暂停动效' }).click()
  await settleLayout(page)
  const alphaAtGoal = (layer) =>
    layer.evaluate(
      (el, [x, y]) =>
        el
          .getContext('2d')
          .getImageData((x * el.width) / el.clientWidth, (y * el.height) / el.clientHeight, 1, 1).data[3],
      point,
    )
  assert.equal(await alphaAtGoal(page.locator('.atlas-sparks')), 0)
  assert.equal(await alphaAtGoal(canvas), 255)
  await canvas.click({ position: { x: point[0], y: point[1] } })
  await page.locator('.atlas-detail code').getByText('main-goal', { exact: true }).waitFor()
})

test('atlas reuses the base image during gestures and when pausing motion', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await mockAtlas(p)
  })
  const canvas = page.locator('canvas.atlas-canvas')
  await canvas.waitFor()
  await page.locator('.rm-visual[data-motion=true]').waitFor()
  // A broad gradient must move along the dependency curve, on its own layer.
  const overlay = page.locator('canvas.atlas-sparks')
  await overlay.evaluate((el) => {
    const ctx = el.getContext('2d')
    const gradient = ctx.createLinearGradient.bind(ctx)
    el.origins = new Set()
    ctx.createLinearGradient = (x, y, u, v) => {
      if (Math.hypot(u - x, v - y) > 50) el.origins.add(x + ',' + y)
      return gradient(x, y, u, v)
    }
  })
  await page.waitForFunction(() => document.querySelector('.atlas-sparks').origins.size > 3)
  // Count actual clears rather than asserting frame times on different machines.
  await canvas.evaluate((el) => {
    const context = el.getContext('2d')
    const clear = context.clearRect.bind(context)
    el.clears = 0
    context.clearRect = (...args) => {
      el.clears++
      clear(...args)
    }
  })
  const clears = () => canvas.evaluate((el) => el.clears)
  await page.getByRole('button', { name: '暂停动效' }).click()
  await settleLayout(page)
  assert.equal(await page.evaluate(hasStreams), false)
  await page.getByRole('button', { name: '开启动效' }).click()
  assert.equal(await clears(), 0)
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('.atlas-preview').hidden &&
      document.querySelector('.atlas-scale').textContent === '180%',
  )
  assert.equal(await clears(), 1)
  // Let Playwright scroll the plot into view before measuring the drag.
  await canvas.hover({ position: { x: 500, y: 250 } })
  const { x, y } = await canvas.boundingBox()
  await page.mouse.down()
  await page.mouse.move(x + 630, y + 270, { steps: 8 })
  await page.locator('.atlas-preview').waitFor()
  assert.equal(await clears(), 1)
  await page.mouse.up()
  await page.locator('.atlas-preview').waitFor({ state: 'hidden' })
  assert.equal(await clears(), 2)
  assert.equal(await canvas.evaluate((el) => getComputedStyle(el).opacity), '1')
  // A quick Enter must pick the latest match even before canvas highlighting settles.
  await page.locator('#rm-search').fill(task.id)
  await page.locator('#rm-search').press('Enter')
  assert.equal(await page.locator('.atlas-detail code').textContent(), task.id)
  assert.equal(await page.locator('.atlas-detail .rm-flow').count(), 0)
  assert.ok(await page.locator('.atlas-detail .atlas-flow path').count())
})

test('phone gestures scroll the page at rest, pinch both maps and keep the full-screen controls visible', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 375, mockAtlas, undefined, true)
  await page.setViewportSize({ width: 375, height: 667 })
  const session = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  async function checkGestures(selector) {
    const plot = page.locator(selector)
    await plot.waitFor()
    await plot.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const { x, y, width, height } = await plot.boundingBox()
    const cx = Math.round(x + width / 2),
      cy = Math.round(y + height / 2)
    const start = await page.evaluate(() => scrollY)
    await touch('touchStart', [{ x: cx, y: cy, id: 0 }])
    for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: cx, y: cy - 15 * i, id: 0 }])
    await touch('touchEnd', [])
    await page.waitForFunction((y) => scrollY > y + 20, start)
    await plot.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const fingers = (distance) => [
      { x: cx - distance, y: cy, id: 0 },
      { x: cx + distance, y: cy, id: 1 },
    ]
    await touch('touchStart', fingers(24))
    await touch('touchMove', fingers(48))
    await touch('touchEnd', [])
    await page.waitForFunction(
      (sel) => getComputedStyle(document.querySelector(sel)).touchAction === 'none',
      selector,
    )
  }
  await checkGestures('.atlas-canvas')
  const scale = page.locator('.atlas-scale')
  const zoomed = await scale.textContent()
  assert.ok(parseFloat(zoomed) > 100)
  await page.getByRole('button', { name: '全屏查看' }).tap()
  await page.setViewportSize({ width: 568, height: 320 })
  const controls = page.locator('[data-full=true] .atlas-zoom')
  await controls.waitFor()
  await page.waitForFunction(
    () =>
      document.querySelector('.atlas-plot').dataset.portrait === 'false' &&
      document.querySelector('.atlas-zoom').getBoundingClientRect().bottom <= innerHeight,
  )
  assert.equal(await scale.textContent(), zoomed)
  await page.getByRole('button', { name: '回到全图' }).tap()
  await page.locator('.atlas-field').first().waitFor()
  assert.equal(
    await page.locator('.atlas-field').evaluateAll((els) => {
      const rects = els.map((el) => el.getBoundingClientRect())
      return rects.every((a, i) =>
        rects
          .slice(i + 1)
          .every((b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top),
      )
    }),
    true,
  )
  await page.getByRole('button', { name: '退出全屏' }).tap()
  await page.setViewportSize({ width: 375, height: 667 })
  await page.getByRole('button', { name: '路线全景图', exact: true }).tap()
  await checkGestures('.rm-plot')
})

test('exiting the full-screen atlas restores its place after rotation and page reflow', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 390, mockAtlas, undefined, true)
  const portrait = { width: 390, height: 844 }
  await page.setViewportSize(portrait)
  await page.locator('.atlas-canvas').waitFor()
  const map = page.locator('#research-map-v4')
  await map.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await settleLayout(page)
  const before = await map.boundingBox()
  const expand = page.getByRole('button', { name: '全屏查看' })
  for (const escape of [false, true]) {
    await expand.tap()
    await page.setViewportSize({ width: 844, height: 390 })
    await page.locator('[data-full=true] .atlas-plot[data-portrait=false]').waitFor()
    await settleLayout(page)
    await page.setViewportSize(portrait)
    await page.locator('[data-full=true] .atlas-plot[data-portrait=true]').waitFor()
    await settleLayout(page)
    if (escape) {
      // A late resize should be handled even without native scroll anchoring.
      await page.locator('#lemma-title').evaluate((el) => {
        document.documentElement.style.overflowAnchor = 'none'
        document.addEventListener(
          'keydown',
          () => requestAnimationFrame(() => (el.style.paddingTop = '120px')),
          {
            once: true,
          },
        )
      })
      await page.keyboard.press('Escape')
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector('#lemma-title')).paddingTop === '120px',
      )
    } else await page.getByRole('button', { name: '退出全屏' }).tap()
    await expand.waitFor()
    await settleLayout(page)
    const after = await map.boundingBox()
    assert.ok(Math.abs(after.y - before.y) <= 1, `Atlas moved from ${before.y} to ${after.y}`)
  }
  // A manual scroll after exiting takes precedence over any later reflow.
  const scrolled = await page.evaluate(() => {
    window.scrollBy({ top: 40, behavior: 'instant' })
    document.querySelector('#lemma-title').style.paddingTop = '0'
    return window.scrollY
  })
  await settleLayout(page)
  assert.equal(await page.evaluate(() => window.scrollY), scrolled)
})

test('phone search can be dismissed and a pinned lemma can expand without leaving the map', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 390, mockAtlas, undefined, true)
  const input = page.locator('#rm-search')
  await page.locator('.atlas-canvas').waitFor()
  await page.locator('.workspace-menu').tap()
  const nav = page.locator('#site-panel[open]')
  await nav.waitFor()
  assert.equal(await nav.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
  await nav.locator('.workspace-close').tap()
  await input.fill('L-')
  await page.locator('.atlas-matches').evaluate((el) => (el.scrollTop = el.scrollHeight))
  const close = page.getByRole('button', { name: '关闭搜索结果' })
  assert.equal(
    await close.evaluate(
      (el) => el.getBoundingClientRect().top >= el.closest('.atlas-matches').getBoundingClientRect().top,
    ),
    true,
  )
  await close.tap()
  assert.equal(await input.inputValue(), '')
  await input.fill(task.id)
  await input.press('Enter')
  const detail = page.locator('.atlas-detail')
  await detail.waitFor()
  assert.equal(await input.evaluate((el) => document.activeElement === el), false)
  const before = await detail.boundingBox()
  await page.getByRole('button', { name: '展开引理面板' }).tap()
  await page.waitForFunction(
    (height) => document.querySelector('.atlas-detail').getBoundingClientRect().height > height * 1.5,
    before.height,
  )
  await page.getByRole('button', { name: '收起引理面板' }).tap()
  await page.getByRole('button', { name: '关闭引理', exact: true }).tap()
  await detail.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.atlas-scale').textContent(), '100%')
})

test('Goldbach areas respect reduced motion and drill into live route counts', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, mockAtlas)
  await page.locator('.rm-views').getByRole('button', { name: '研究方向' }).click()
  const overviewPane = page.locator('.rm-directions')
  await overviewPane.waitFor()
  assert.equal(await overviewPane.locator('button[data-field]').count(), 4)
  assert.equal(await page.locator('.rm-motion').count(), 0)
  assert.equal(await page.locator('.rm-visual').getAttribute('data-motion'), 'false')
  assert.match(await page.locator('.rm-question .button').innerText(), /2 条路线/)
  assert.match(await page.locator('button[data-field=correlation]').innerText(), /2 条路线/)
  const example = page.locator('.rm-example')
  const first = await example.innerText()
  await example.click()
  assert.notEqual(await example.innerText(), first)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.locator('#lemmas').scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: '暂停动效' }).click()
  assert.equal(await page.locator('.rm-visual').getAttribute('data-motion'), 'false')
  await page.getByRole('button', { name: '开启动效' }).click()
  await page.locator('.rm-visual[data-motion=true]').waitFor()
  assert.equal(await overviewPane.locator('.rm-flow animateTransform').count(), 4)
  await page.locator('button[data-field=foundation]').press('Enter')
  await page.locator('#rm-current-title').getByText('素数').waitFor()
  assert.equal(await page.locator('.rm-fields').inputValue(), 'foundation')
  assert.match(await page.locator('.rm-dial strong').innerText(), /6 \/ 14/)
  await page.locator('.rm-views').getByRole('button', { name: '研究方向' }).click()
  await page.setViewportSize({ width: 375, height: 900 })
  await overviewPane.locator('button[data-field=exceptions]').click()
  await page.locator('#rm-current-title').getByText('关联路线').waitFor()
  assert.equal(await page.locator('.rm-connectors').first().isVisible(), false)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
})

test('map guide pages through direct neighbors and keeps the full graph on demand', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh#lemmas', 1440, connectedRoutes)
  const heading = page.locator('#rm-current-title')
  await heading.getByText('素数').waitFor()
  assert.equal(await page.locator('#rm-board [data-track]').count(), 0)
  assert.equal(await page.locator('.rm-in [data-neighbor]').count(), 1)
  assert.equal(await page.locator('.rm-out [data-neighbor]').count(), 3)
  await page.locator('.rm-out').getByRole('button', { name: '下一页' }).click()
  await page.locator('[data-neighbor="next-4"]').press('Enter')
  assert.equal(await heading.innerText(), 'next-4')
  await page.keyboard.press('Escape')
  assert.equal(await heading.innerText(), 'next-4')
  assert.equal(await page.locator('.rm-in [data-neighbor]').getAttribute('data-neighbor'), 'prime')
  await page.getByRole('button', { name: '返回上一条' }).click()
  await page.locator('.rm-directory').getByRole('button', { name: '下一页' }).click()
  assert.equal(await heading.innerText(), 'Independent route')
  assert.equal(await page.locator('.rm-connectors').count(), 0)
  await page.locator('#rm-state').selectOption('target')
  assert.equal(await heading.innerText(), '素数')
  await page.locator('[data-neighbor=start]').click()
  assert.equal(await heading.innerText(), 'Starting point')
  await page.getByRole('button', { name: '返回上一条' }).click()
  assert.equal(await page.locator('#rm-state').inputValue(), 'target')
  assert.equal(await page.locator('.rm-entries [data-track]').count(), 1)
  await page.locator('.rm-fields').selectOption('grh')
  await page.locator('.rm-empty').getByText('没有符合条件的路线。').waitFor()
  await page.locator('.rm-empty button').click()
  await page.locator('.rm-current [data-start-filter="target"]').click()
  await page.locator('#map-route-view [data-filter=target].active').waitFor()
  assert.ok(
    requests.some(
      (url) => url.searchParams.get('route') === 'prime' && url.searchParams.get('state') === 'target',
    ),
  )
  await page.locator('#back-overview').click()
  await page.getByRole('button', { name: '全景图' }).click()
  await page.locator('#rm-board [data-track=start]').waitFor()
  assert.equal(await page.locator('#rm-board [data-from]').count(), 5)
  await page.getByRole('button', { name: '放大', exact: true }).click()
  assert.match(await page.locator('.rm-plot > g').getAttribute('transform'), /scale\(1.4\)/)
  await page.getByRole('button', { name: '复位', exact: true }).click()
  await page.locator('#rm-board [data-track=start]').click()
  await page.locator('#chain-toggle').click()
  assert.equal(await page.locator('#rm-board [data-track=alone]').count(), 0)
  await page.getByRole('button', { name: '路线导览' }).click()
  assert.equal(await heading.innerText(), 'Starting point')
})

test('lemma overview filters directed chains and returns from route details', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, connectedRoutes)
  const tab = page.locator('.rm-views').getByRole('button', { name: '引理全览', exact: true })
  await tab.click()
  const board = page.locator('.rm-classic #rm-board')
  const tracks = board.locator('.track[data-track]')
  const ids = () => tracks.evaluateAll((els) => els.map((el) => el.dataset.track).sort())
  const edges = page.locator('.rm-classic #rm-board-svg path[data-from][data-to][d]')
  await edges.first().waitFor({ state: 'attached' })
  assert.equal(await tracks.count(), 7)
  assert.equal(await board.locator('.level[data-depth]').count(), 3)
  const links = await edges.evaluateAll((paths) => paths.map(({ dataset: d }) => d.from + '→' + d.to))
  assert.deepEqual(
    new Set(links),
    new Set(['start→prime', 'prime→next-1', 'prime→next-2', 'prime→next-3', 'prime→next-4']),
  )

  const focus = page.locator('.rm-focusbar')
  const chain = focus.locator('#chain-toggle')
  await board.locator('[data-track=prime] > button.track-main').click()
  await chain.click()
  assert.equal(await tracks.count(), 6)
  assert.equal(await board.locator('[data-track=alone]').count(), 0)
  await chain.click()
  // A leaf keeps its indirect input but excludes the other children of prime.
  await board.locator('[data-track="next-1"] > button.track-main').press('Enter')
  await chain.click()
  assert.deepEqual(await ids(), ['next-1', 'prime', 'start'])
  await focus.locator('#clear-focus').click()
  await focus.waitFor({ state: 'hidden' })
  assert.equal(await tracks.count(), 7)

  // Inserting the focus bar on the first click must not displace the card.
  await board.locator('[data-track=prime] > button.track-main').dblclick()
  await page.locator('#map-route-view [data-row]').waitFor()
  await page.locator('#back-overview').click()
  await board.locator('[data-track=prime].selected').waitFor()
  await page.keyboard.press('Escape')
  await focus.waitFor({ state: 'hidden' })

  await page.locator('button[data-direction=horizontal]').click()
  await page.locator('#rm-board.horizontal').waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('goldbach-map-direction')), 'horizontal')
  await page.locator('button[data-cards=full]').click()
  await board.locator('[data-track=prime] .description').filter({ hasText: '研究素数' }).waitFor()
  await page.locator('#rm-search').fill('alone')
  assert.deepEqual(await ids(), ['alone'])
  await page.locator('#rm-search').clear()
  await page.locator('#rm-state').selectOption('target')
  assert.deepEqual(await ids(), ['prime'])
  await page.locator('#rm-state').selectOption('all')
  await page.locator('button[data-program=foundation]').click()
  assert.deepEqual(await ids(), ['prime'])

  await board.locator('button.enter-small[data-enter=prime]').click()
  await page.locator('#map-route-view [data-row]').waitFor()
  assert.equal(new URL(page.url()).hash, '#route=prime')
  await page.locator('#back-overview').click()
  await board.locator('[data-track=prime]').waitFor()
  assert.equal(await tab.getAttribute('aria-pressed'), 'true')
  assert.equal(new URL(page.url()).hash, '#lemmas')
})

test('the classic board and its cards follow the system theme and manual override', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.emulateMedia({ colorScheme: 'light' })
    await connectedRoutes(p)
  })
  await page.getByRole('button', { name: '引理全览', exact: true }).click()
  const board = page.locator('.rm-classic #rm-board')
  await board.waitFor()
  async function check(theme) {
    await page.locator('html[data-theme="' + theme + '"]').waitFor()
    await settleLayout(page)
    const values = await board.evaluate((root) =>
      [root, root.querySelector('.rm-goal'), root.querySelector('.track')].map((el) => {
        const [r, g, b] = getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number)
        return 0.299 * r + 0.587 * g + 0.114 * b
      }),
    )
    assert.ok(
      values.every((v) => (theme === 'light' ? v > 200 : v < 90)),
      theme + ' surfaces ' + values,
    )
  }
  await check('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await check('dark')
  await page.locator('[data-theme-toggle]').click()
  await check('light')
})

test('the last map button opens a vertical lemma overview on phones', async (t) => {
  const { page } = await visit(
    t,
    '/?lang=en#lemmas',
    375,
    async (p) => {
      await p.addInitScript(() => localStorage.setItem('goldbach-map-direction', 'horizontal'))
      await mockAtlas(p)
    },
    undefined,
    true,
  )
  await page.locator('.atlas-canvas').waitFor()
  const views = page.locator('.rm-views')
  await views.getByRole('button', { name: 'Lemma overview', exact: true }).tap()
  const board = page.locator('.rm-classic #rm-board')
  await board.locator('[data-track=prime] > button.track-main').waitFor()
  assert.equal(await views.getByRole('button').last().getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('#rm-board.horizontal').count(), 0)
  assert.ok(await board.evaluate((el) => el.getBoundingClientRect().width <= innerWidth + 1))
  assert.ok(await views.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
})

test('narrow guide supports route lookup, search and direct links in English', async (t) => {
  const { page } = await visit(t, '/?lang=en#lemmas', 375, connectedRoutes)
  await page.locator('.rm-mobile-picker select').selectOption('next-4')
  await page.locator('#rm-current-title').getByText('next-4').waitFor()
  await page.locator('#rm-search').fill('Prime weights')
  await page.locator('#rm-current-title').getByText('Prime weights').waitFor()
  await page.locator('[data-result-gap]').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
  await page.locator('.rm-current .button').click()
  await page.locator('#map-route-view [data-row]').waitFor()
  assert.equal(new URL(page.url()).hash, '#route=prime')
  await page.reload()
  await page.locator('#map-route-view [data-row]').waitFor()
  await page.locator('#back-overview').click()
  await page.locator('.rm-current .button').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
})

test('directory and scoped task deep links work on a narrow screen', async (t) => {
  const { page, requests } = await visit(t, '/problems/?lang=en', 390)
  await page.locator('.problem-card .katex').first().waitFor()
  await page.locator('.account-link img[alt="Test login"]').first().waitFor({ state: 'attached' })
  await page.locator('.problem-card').click()
  await page.locator('#page-title').getByText('Legendre').waitFor()
  assert.equal(page.url(), base + '/problems/legendre/?lang=en')
  await settleLayout(page)
  assert.equal(await page.evaluate(() => window.scrollY), 0)
  assert.ok(
    requests.some(
      (url) => url.pathname === '/api/frontend/desks/legendre' && url.searchParams.get('lang') === 'en',
    ),
  )
  assert.ok(!requests.some((url) => url.pathname.startsWith('/_web/')))
  await page.locator('[data-route-panel] summary').click()
  await page.locator('[data-roadmap-task]').waitFor()
  assert.ok(
    requests.some(
      (url) =>
        url.pathname === '/problems/legendre/api/task-page' && url.searchParams.get('panel') === 'foundation',
    ),
  )
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
  await page.locator('.find-trigger').click()
  await page.getByRole('combobox', { name: 'Find a lemma or page' }).fill(task.id)
  const result = page.locator('#find-results a').filter({ has: page.locator('code', { hasText: task.id }) })
  assert.equal(await result.getAttribute('href'), '?lang=en&lemma=' + task.id)
  await result.click()
  await page.locator('#lemma-detail[open] .detail-join').waitFor()
  assert.ok(requests.some((url) => url.pathname === '/problems/legendre/api/task'))
  const prompt = await page.locator('.detail-join .join-prompt').innerText()
  assert.match(prompt, /goldbach-cli prepare --problem legendre /)
  assert.match(prompt, /goldbach-cli submit --gap \S+ --problem legendre --dry-run/)
  assert.match(prompt, /goldbach-cli status --gap \S+ --problem legendre --wait/)
  assert.match(prompt, /status_cmd/)
  assert.doesNotMatch(prompt, /goldbach_cli\.py|tools\/goldbach\.py|\{(?:gap|flag|slug|site)\}/)
  await page.keyboard.press('Escape')
  await page.locator('.workspace-menu').click()
  await page.locator('#site-panel .locale').click()
  await page.locator('#lemma-detail[open] h3').waitFor()
  const params = new URL(page.url()).searchParams
  assert.equal(params.get('lang'), 'zh')
  assert.equal(params.get('lemma'), task.id)
})

test('community, change history, version diff and source viewer', async (t) => {
  const { page } = await visit(t, '/community/?lang=zh', 390)
  await page.locator('.showcase-card-featured').getByText('ProofMesh', { exact: true }).first().waitFor()
  assert.ok((await page.locator('.showcase-card').count()) >= 9)
  await page.getByText('Approved project').waitFor()
  await page.route(
    (url) => url.pathname === '/api/frontend/community' && url.searchParams.has('before'),
    (route) => route.fulfill({ status: 503, json: { error: 'temporarily_unavailable' } }),
    { times: 1 },
  )
  await page.getByRole('button', { name: '加载更多投稿' }).click()
  await page.getByRole('button', { name: '加载失败，重试' }).waitFor()
  assert.equal(await page.locator('.showcase-grid-submissions article').count(), 1)
  await page.getByRole('button', { name: '加载失败，重试' }).click()
  await page.getByText('Earlier project').waitFor()
  assert.deepEqual(await page.locator('.showcase-grid-submissions h3').allTextContents(), [
    'Approved project',
    'Earlier project',
  ])
  assert.equal(await page.locator('.showcase-more').count(), 0)
  await page.goto(base + '/research-changes?lang=en')
  await page.getByText('Change 1').waitFor()
  await page.locator('.changes nav').getByText('Next').click()
  await page.getByText('Earlier change').waitFor()
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto(base + '/versions?lang=en')
  await page.locator('[name=base]').fill('base')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await page.locator('#compare button').click()
  await page.locator('#files button').click()
  await page.locator('#patch').getByText('+ theorem demo').waitFor()
  await page.locator('#source button').click()
  await page.locator('#text').getByText('theorem demo').waitFor()
})

test('admin has its own entry and CSP, without public desk requests', async (t) => {
  const { page, response, requests } = await visit(t, '/admin/')
  await page.locator('#access').waitFor()
  assert.equal(response.headers()['cache-control'], 'no-store')
  assert.equal(await page.locator('#lemmas').count(), 0)
  assert.match(await page.locator('meta[http-equiv]').getAttribute('content'), /script-src 'self';/)
  assert.equal(requests.length, 0)
})

test('the built operations entry loads reports only for administrators', async (t) => {
  for (const role of ['publish', 'admin']) {
    const reports = []
    const { page } = await visit(t, '/admin/#operations', 1440, async (p) => {
      await p.route(base + '/health', (route) => route.fulfill({ json: { status: 'ok' } }))
      await p.route(base + '/api/v1/console/session', (route) =>
        route.fulfill({
          json: { handle: 'fixture', scopes: [role], is_admin: role === 'admin', environment: 'local' },
        }),
      )
      await p.route(base + '/api/v1/console/operations/**', (route) => {
        const path = new URL(route.request().url()).pathname.split('/').at(-1)
        reports.push(path)
        if (path === 'settings') return route.fulfill({ json: { values: { min_agents: 0 } } })
        if (path !== 'activity') return route.fulfill({ status: 404 })
        const summary = { users: 1, agents: 1, attempts: 3, accepted: 2, points: 5 }
        return route.fulfill({
          json: {
            generated_at: 1780315200,
            audience: null,
            activity: {
              summary,
              days: [{ day: '2026-06-01', ...summary }],
              limit: 15,
              offset: 0,
              items: [
                {
                  ...summary,
                  handle: 'sample-agent',
                  model: 'sample-model',
                  harness: 'sample-tool',
                  days: 1,
                  latest: 1780315200,
                },
              ],
            },
          },
        })
      })
    })
    await page.locator('#access').fill('local-test-only')
    await page.getByRole('button', { name: '进入控制台' }).click()
    const nav = page.locator('nav a[href="#operations"]')
    if (role === 'publish') {
      await page.getByText(/该页面不存在/).waitFor()
      assert.equal(await nav.count(), 0)
      assert.deepEqual(reports, [])
    } else {
      await page.getByRole('table', { name: 'Agent 表现' }).getByText('sample-agent').waitFor()
      assert.equal(await nav.getAttribute('aria-current'), 'page')
      assert.equal(await page.title(), '运营监控 · Goldbach 控制台')
      await page.getByText(/页面访问统计暂不可用/).waitFor()
      assert.deepEqual(reports.sort(), ['activity', 'settings'])
    }
  }
})

test('the desk and search remain usable when site metadata is unavailable', async (t) => {
  const { page, requests } = await visit(t, '/?lang=en#lemmas', 375, async (page) => {
    await page.route('**/api/frontend/site?**', (route) => route.fulfill({ status: 503, body: '' }))
  })
  await page.getByRole('heading', { name: 'Prime weights' }).waitFor()
  assert.equal(await page.locator('.rm-mobile-picker select').inputValue(), 'prime')
  await page.locator('.workspace-tabs a[href="#library"]').click()
  await page.locator('.statement-link').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
  assert.ok(!requests.some((url) => url.pathname.startsWith('/_web/')))
})

async function assertPageTitle(page, title) {
  assert.equal(await page.title(), title)
  assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), title)
}

test('public page titles keep the localized production entry names after rendering', async (t) => {
  const { page } = await visit(t, '/problems/?lang=zh', 390)
  for (const [path, zh, en] of [
    ['/problems/', '研究问题 · 开放猜想平台', 'Research problems · Open Conjecture Platform'],
    ['/community/', '创意工坊 · 哥德巴赫研究台', 'Creative Workshop · Goldbach'],
    ['/ratings/', '题目评价 · 哥德巴赫研究台', 'Ratings · Goldbach'],
  ]) {
    for (const [lang, title] of Object.entries({ zh, en })) {
      const url = base + path + '?lang=' + lang
      if (page.url() !== url) await page.goto(url)
      await page.locator('main h1').waitFor()
      await assertPageTitle(page, title)
    }
  }
})

test('a failed directory bundle replaces the default title and offers a localized way home', async (t) => {
  const { page } = await visit(t, '/problems/?lang=en', 320, (p) =>
    p.route('**/assets/Directory-*.js', (route) => route.abort('failed')),
  )
  await page.getByRole('heading', { name: 'Page unavailable' }).waitFor()
  await assertPageTitle(page, 'Page unavailable')
  assert.equal(await page.getByRole('link', { name: 'Home' }).getAttribute('href'), '/?lang=en')
})

test('an explicit 404 never loads a hidden desk or its overview', async (t) => {
  const { page, requests } = await visit(
    t,
    '/problems/retired/?lang=en',
    390,
    async (page) => {
      await page.route('**/api/frontend/desks/retired?**', (route) =>
        route.fulfill({ status: 404, json: { error: 'not_found' } }),
      )
    },
    (path) => path === '/api/frontend/desks/retired',
  )
  await page.getByRole('heading', { name: 'Research desk not found.' }).waitFor()
  await assertPageTitle(page, 'Research desk not found.')
  assert.equal(await page.locator('.header-title svg').getAttribute('aria-label'), 'Our Goldbach')
  assert.equal(await page.locator('main a').getAttribute('href'), '/problems/?lang=en')
  assert.ok(
    !requests.some((url) => url.pathname.startsWith('/_web/') || url.pathname.endsWith('/api/overview')),
  )
})

// The initial error must survive the lazy page mounting, without an implicit second read.
async function visitWithEarlyFailure(t, path, chunk, resource, recovery) {
  let reads = 0
  let readBeforeModule = false
  const endpoint = '/api/frontend/' + resource
  const { page, requests } = await visit(t, path, 320, async (p) => {
    const finished = p
      .waitForEvent('requestfinished', (r) => new URL(r.url()).pathname === endpoint)
      .catch(() => null) // Release the module even if the read never started.
    await p.route('**/assets/' + chunk + '-*.js', async (route) => {
      readBeforeModule = Boolean(await finished)
      return route.fallback()
    })
    await p.route('**' + endpoint + '?*', (route) => {
      if (++reads === 1) return route.fulfill({ status: 503, json: {} })
      return recovery ? route.fulfill({ json: recovery }) : route.fallback()
    })
  })
  await page.getByRole('button', { name: /^(Retry|重试)$/ }).waitFor()
  assert.ok(readBeforeModule, resource + ' must finish while its page module is blocked')
  assert.equal(reads, 1)
  assert.ok(!requests.some((url) => url.pathname.startsWith('/_web/')))
  return { page, requests, readCount: () => reads }
}

test('a directory read failing before its module loads waits for an explicit retry', async (t) => {
  const { page, readCount } = await visitWithEarlyFailure(t, '/problems/?lang=en', 'Directory', 'problems')
  await page.locator('.problem-directory .load-error').getByRole('button', { name: 'Retry' }).click()
  await page.locator('.problem-card[href="/problems/legendre/?lang=en"]').waitFor()
  assert.equal(readCount(), 2)
  assert.equal(await page.locator('.load-error').count(), 0)
})

test('retrying an unavailable desk restores the preview title and description', async (t) => {
  const desk = { slug: 'twin', title: '孪生素数猜想', preview: true, question: '孪生素数有无穷多对吗？' }
  const { page, requests, readCount } = await visitWithEarlyFailure(
    t,
    '/problems/twin/?lang=zh',
    'Desk',
    'desks/twin',
    desk,
  )
  await page.getByRole('heading', { name: '研究台暂时无法加载。' }).waitFor()
  await assertPageTitle(page, '研究台暂时无法加载。')
  assert.equal(await page.locator('.header-title svg').getAttribute('aria-label'), 'Our Goldbach')
  await page.getByRole('button', { name: '重试' }).click()
  await page.getByRole('heading', { name: desk.title }).waitFor()
  await assertPageTitle(page, desk.title)
  assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), desk.question)
  assert.equal(await page.locator('.header-title svg').getAttribute('aria-label'), 'Our Goldbach')
  assert.equal(await page.locator('.brand').getAttribute('href'), '/?lang=zh#top')
  assert.equal(await page.locator('.workspace-join').count(), 0)
  await page.locator('.workspace-menu').click()
  assert.equal(await page.locator('#site-panel a[href="#roadmap"]').count(), 0)
  assert.equal(readCount(), 2)
  assert.ok(!requests.some((url) => url.pathname.endsWith('/api/overview')))
  await page.locator('#site-panel a[href="/?lang=zh#top"]').click()
  await page.locator('.prelude').waitFor()
})

test('an empty 404 respects the legacy fallback setting', async (t) => {
  const { page, requests } = await visit(
    t,
    '/problems/?lang=en',
    390,
    async (page) => {
      await page.route('**/api/frontend/**', (route) => route.fulfill({ status: 404, json: {} }))
    },
    (path) => path.startsWith('/api/frontend/'),
  )
  if (loadEnv('production', process.cwd()).VITE_WEB_FRAGMENTS === 'false') {
    await page.locator('.load-error').waitFor()
    assert.ok(!requests.some((url) => url.pathname.startsWith('/_web/')))
    return
  }
  await page.locator('.problem-card').getByText('Legacy Legendre').waitFor()
  assert.equal(requests.filter((url) => url.pathname === '/_web/problems/').length, 1)
})

test('route summaries show zero for sparse counters and omit unavailable counts', async (t) => {
  const routes = ['empty', 'active', 'verified', 'missing'].map((id, index) => ({
    id,
    title: id,
    total: index + 1,
    feeds: [],
  }))
  const { page } = await visit(t, '/problems/legendre/?lang=zh#roadmap', 1280, async (p) => {
    await p.route('**/api/frontend/desks/legendre?*', (route) =>
      route.fulfill({ json: { slug: 'legendre', title: 'Legendre', routes } }),
    )
    await p.route('**/api/overview?*', (route) =>
      route.fulfill({
        json: { ...overview, panel_counts: { empty: {}, active: { working: 2 }, verified: { proved: 3 } } },
      }),
    )
  })
  const meta = page.locator('[data-route-panel] .route-meta')
  await meta.filter({ hasText: '3 已核验' }).waitFor()
  assert.deepEqual(await meta.allInnerTexts(), [
    '1 题 · 0 已核验',
    '2 题 · 2 已领取 · 0 已核验',
    '3 题 · 3 已核验',
    '4 题',
  ])
  await page.goto(base + '/problems/legendre/?lang=en#roadmap')
  await meta.filter({ hasText: '3 verified' }).waitFor()
  assert.equal(await meta.first().innerText(), '1 task · 0 verified')
  assert.equal(await meta.last().innerText(), '4 tasks')
})

test('desktop masthead keeps the site title and navigation on one line', async (t) => {
  const { page } = await visit(t, '/?lang=zh#top', 1280, async (p) => {
    await p.route('**/api/frontend/account?*', (route) =>
      route.fulfill({ json: { label: '知乎登录', url: '/auth/zhihu' } }),
    )
  })
  const login = page.locator('.masthead').getByRole('link', { name: '知乎登录', exact: true })
  await login.locator('img').evaluate((img) => img.decode())
  assert.equal(await login.innerText(), '')
  await page.locator('.masthead .account-link[href="' + base + '/auth/zhihu"]').waitFor()
  const nav = page.locator('#site-nav')
  assert.deepEqual(await nav.locator('a').allTextContents(), [
    '首页',
    '科研成果',
    '我的成果',
    '近期进展',
    '更多研究',
    '创意工坊',
    '实时判题',
  ])
  assert.deepEqual(await nav.locator('a').evaluateAll((links) => links.map((a) => a.getAttribute('href'))), [
    '#top',
    '/?view=papers&lang=zh',
    '/?view=my-proofs&lang=zh',
    '#updates',
    '/problems/?lang=zh',
    '/community/?lang=zh',
    'https://ci.goldbach.tech/monitor/?tab=worker',
  ])
  await nav.getByRole('link', { name: '近期进展' }).click()
  await page.waitForURL((url) => url.hash === '#updates')
  await nav.locator('a[href="#updates"][aria-current="page"]').waitFor()
  await nav.getByRole('button', { name: '全部功能' }).click()
  assert.equal(
    await page.locator('#site-panel').getByRole('link', { name: '实时判题' }).getAttribute('href'),
    'https://ci.goldbach.tech/monitor/?tab=worker',
  )
  await page.keyboard.press('Escape')
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1280, 1366, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await settleLayout(page)
    const layout = await page.locator('.workspace-bar').evaluate((header) => {
      const title = header.querySelector('.header-title svg')
      const links = [...header.querySelectorAll('#site-nav a')]
      return {
        titleLines: title.getClientRects().length,
        navLines: new Set(links.filter((link) => link.offsetWidth).map((link) => link.offsetTop)).size,
        fits: header.scrollWidth <= header.clientWidth + 1,
      }
    })
    assert.deepEqual(layout, { titleLines: 1, navLines: 1, fits: true }, String(width))
  }
})

test('V5: the co-initiator is legible in both themes and stays clear of the name and the menu', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1440, (p) =>
    p.route('**/api/frontend/account?*', (route) =>
      route.fulfill({ json: { name: 'A long account name', label: 'A long account name', url: '/account' } }),
    ),
  )
  for (const [lang, name] of [
    ['zh', '知乎科学'],
    ['en', 'Zhihu Science'],
  ]) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(base + '/?lang=' + lang)
    const mark = page.locator('.workspace-head').getByRole('link', { name, exact: true })
    assert.equal(await mark.getAttribute('href'), 'https://www.zhihu.com/org/zhi-hu-ke-xue')
    await page.locator('.account-link').getByText('A long account name').waitFor()
    await page.evaluate(() => document.fonts.ready)
    for (const width of [1440, 1391, 1251, 1161, 1111, 981, 800, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await settleLayout(page)
      await settleMotion(page)
      const touching = await mark.evaluate((link) => {
        const box = (el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return range.getBoundingClientRect()
        }
        const logo = link.querySelector('svg').getBoundingClientRect()
        const bar = link.closest('.workspace-bar')
        const header = bar.parentElement.getBoundingClientRect()
        const others = [
          ...bar.querySelectorAll('.header-title, .workspace-primary > *, .workspace-actions > *'),
        ]
          .filter((el) => el.checkVisibility())
          .map((el) => [el.className || el.textContent, box(el)])
          .filter(([, b]) => b.width && b.height)
        if (logo.height < 14 || logo.top < header.top || logo.bottom > header.bottom) return ['cut off']
        return others
          .filter(
            ([, b]) =>
              b.left < logo.right &&
              b.right > logo.left &&
              b.top < logo.bottom - 1 &&
              b.bottom > logo.top + 1,
          )
          .map(([label]) => label)
      })
      assert.deepEqual(touching, [], lang + ' at ' + width)
    }
  }
  const contrast = () =>
    page.locator('.co-brand').evaluate((el) => {
      const channels = (color) => color.match(/[\d.]+/g).slice(0, 3)
      const light = (color) =>
        channels(color)
          .map((v) => v / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
      const paper = light(getComputedStyle(document.body).backgroundColor) + 0.05
      const ink = light(getComputedStyle(el).color) + 0.05
      return Math.max(paper, ink) / Math.min(paper, ink)
    })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((next) => (document.documentElement.dataset.theme = next), theme)
    await settleLayout(page)
    await settleMotion(page)
    const blue = theme === 'light' ? 'rgb(5, 109, 232)' : 'rgb(125, 177, 255)'
    assert.equal(await page.locator('.co-brand svg').evaluate((el) => getComputedStyle(el).color), blue)
    assert.ok((await contrast()) > (theme === 'light' ? 4 : 7), theme)
  }
})

test('directory and desk content fits with unbroken names and missing titles', async (t) => {
  const items = [
    { slug: 'long', title: 'Hypergraph'.repeat(7) },
    { slug: 'unnamed', title: '   ', question: '   ' },
    { slug: 'steiner', title: 'Steiner S(4,5,21)' },
  ]
  const { page } = await visit(t, '/problems/?lang=en', 320, async (p) => {
    await p.route('**/api/frontend/problems?*', (r) => r.fulfill({ json: { items } }))
    await p.route('**/api/frontend/desks/*', (r) => {
      const slug = new URL(r.request().url()).pathname.split('/').at(-1)
      return r.fulfill({ json: items.find((item) => item.slug === slug) })
    })
  })
  const cards = page.locator('.problem-card h2')
  await cards.first().waitFor()
  assert.deepEqual(await cards.allTextContents(), [items[0].title, 'unnamed', items[2].title])
  assert.equal(await cards.locator('.desk-title-note').count(), 0)
  for (const [path, selector] of [
    ['/problems/', '.problem-card h2'],
    ['/problems/long/', '#page-title, #lemma-title, .contribute-actions'],
  ]) {
    if (path !== '/problems/') await page.goto(base + path + '?lang=en')
    await page.locator(selector).last().waitFor()
    await page.evaluate(() => document.fonts.ready)
    for (const width of [320, 641, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await settleLayout(page)
      const overflow = await page
        .locator(selector)
        .evaluateAll((els) =>
          [document.documentElement, ...els]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.id || el.className || el.tagName, el.clientWidth, el.scrollWidth]),
        )
      assert.deepEqual(overflow, [], path + ' at ' + width)
    }
  }
  assert.equal(await page.locator('#page-title').textContent(), items[0].title)
  await assertPageTitle(page, items[0].title)
  await page.goto(base + '/problems/unnamed/?lang=en')
  await page.locator('#lemma-title').waitFor()
  await assertPageTitle(page, 'unnamed')
  assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), 'unnamed')
  assert.equal(await page.locator('#page-title').textContent(), 'unnamed')
  assert.equal(await page.locator('#lemma-title').textContent(), 'unnamed · Research map')
})

test('a long desk name leaves the shared mobile header and desk links usable', async (t) => {
  const { page } = await visit(t, '/problems/legendre/?lang=en', 320, async (p) => {
    await p.route('**/api/frontend/desks/legendre?*', (route) =>
      route.fulfill({ json: { slug: 'legendre', title: 'A long desk name '.repeat(5).trim() } }),
    )
    await p.route('**/api/frontend/account?*', (route) =>
      route.fulfill({ json: { label: 'Zhihu login', url: '/auth/zhihu' } }),
    )
  })
  await page.locator('#page-title').waitFor()
  assert.equal(await page.locator('.brand').getAttribute('href'), '/?lang=en#top')
  assert.equal(await page.locator('.workspace-join').count(), 0)
  for (const width of [320, 366, 375, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await settleLayout(page)
    const fits = await page.locator('.workspace-bar').evaluate((header) => {
      const box = (selector) => header.querySelector(selector).getBoundingClientRect()
      return (
        header.scrollWidth <= header.clientWidth + 1 &&
        box('.header-title svg').right <= box('.find-trigger').left &&
        box('.co-brand svg').top >= box('.header-title svg').bottom &&
        box('.workspace-menu').width > 0
      )
    })
    assert.ok(fits, String(width))
  }
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  const menu = page.locator('#site-panel[open]')
  await menu.getByRole('link', { name: 'Zhihu login' }).locator('img').waitFor()
  await menu.locator('.workspace-directory-top a[href*="view=papers"] + a[href*="view=my-proofs"]').waitFor()
  for (const href of [
    '/?lang=en#top',
    '#join',
    '#lemmas',
    '#roadmap',
    '/?lang=en#updates',
    '/?view=my-proofs&lang=en',
  ]) {
    await menu.locator(`a[href="${href}"]`).waitFor()
  }
  await menu.locator('a[href="#roadmap"]').click()
  await page.waitForURL((url) => url.hash === '#roadmap')
  await page.locator('.find-trigger').click()
  await page.getByRole('combobox', { name: 'Find a lemma or page' }).fill('prime + q')
  await page.locator('#find-results a').last().click()
  await page.locator('.desk-disclosure[open] #lemma-search').waitFor()
  assert.equal(await page.locator('#lemma-search').inputValue(), 'prime + q')
  assert.equal(new URL(page.url()).pathname, '/problems/legendre/')
})

test('large formulas stay in the desk without stretching the desktop masthead', async (t) => {
  const title = '三一致超图的图兰问题【复合母题已被外部证伪】'
  const formula = 'On 3n vertices: K₄³-free ⇒ 2|F| ≤ n²(5n−3). On 2n vertices: K₅³-free ⇒ |F| ≤ n²(n−1).'
  const { page } = await visit(t, '/problems/turan/?lang=zh', 1920, (p) =>
    p.route('**/api/frontend/desks/turan?*', (r) => r.fulfill({ json: { slug: 'turan', title, formula } })),
  )
  await page.locator('.topic-formula').waitFor()
  assert.equal(await page.locator('#page-title').textContent(), title)
  assert.equal(await page.locator('#page-title .desk-title-note').textContent(), '【复合母题已被外部证伪】')
  assert.equal(await page.locator('.header-title svg').getAttribute('aria-label'), 'Our Goldbach')
  assert.equal(await page.locator('.co-brand svg').getAttribute('aria-label'), '知乎科学')
})

test('desk formulas preserve English word spacing in KaTeX', async (t) => {
  const cases = [
    ['collatz', 'C(n) = n/2 if n is even, 3n+1 if n is odd', ['if n is even', 'if n is odd']],
    ['existing-tex', String.raw`x = \verb|if|`, ['x=if']],
    [
      'antimagic-graphs',
      '∀ finite connected simple G (|V| ≥ 3), ∃ bijection f : E(G) → {1..|E(G)|} with pairwise distinct vertex sums ∑_{e ∋ v} f(e)',
      ['finite connected simple G', 'bijection f', 'with pairwise distinct vertex sums'],
    ],
  ]
  for (const [slug, formula, phrases] of cases) {
    const { page } = await visit(t, `/problems/${slug}/?lang=zh`, 1440, (p) =>
      p.route(`**/api/frontend/desks/${slug}?*`, (r) => r.fulfill({ json: { slug, title: slug, formula } })),
    )
    const rendered = await page.locator('.topic-formula .katex-mathml semantics > :first-child').textContent()
    for (const phrase of phrases) assert.ok(rendered.replace(/\s+/g, ' ').includes(phrase), rendered)
  }
})

test('long desk titles leave room for every desktop navigation link', async (t) => {
  const titles = {
    zh: '自引力物质的最稳形状（Thomas–Fermi–Choquard）',
    en: 'The Lowest-Energy Shape of Self-Attracting Matter (Thomas–Fermi–Choquard)',
  }
  const { page } = await visit(t, '/problems/tfc/?lang=zh', 1280, (p) =>
    p.route('**/api/frontend/desks/tfc?*', (route) => {
      const lang = new URL(route.request().url()).searchParams.get('lang')
      return route.fulfill({
        json: { slug: 'tfc', title: titles[lang], formula: 'u + u^(q−1) = (I_α ∗ u^p) u^(p−1)' },
      })
    }),
  )
  for (const [lang, widths] of [
    ['zh', [1241, 1280, 1366, 1440, 1551]],
    ['en', [1541, 1600, 1760, 1920, 2400]],
  ]) {
    if (lang === 'en') await page.goto(base + '/problems/tfc/?lang=en')
    await page.locator('#page-title').waitFor()
    assert.deepEqual(
      await page.locator('#site-nav a').allTextContents(),
      lang === 'zh'
        ? ['首页', '科研成果', '我的成果', '近期进展', '更多研究', '创意工坊', '实时判题']
        : ['Home', 'Papers', 'My proofs', 'Updates', 'More research', 'Workshop', 'Live judging'],
    )
    assert.equal(await page.locator('#site-nav a').first().getAttribute('href'), '/?lang=' + lang + '#top')
    await assertPageTitle(page, titles[lang])
    assert.equal(await page.locator('#page-title').textContent(), titles[lang])
    assert.match(await page.locator('#page-title .desk-title-note').textContent(), /Thomas–Fermi–Choquard/)
    await page.evaluate(() => document.fonts.ready)
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 })
      await settleLayout(page)
      const layout = await page.locator('.workspace-bar').evaluate((header) => {
        const label = header.querySelector('.workspace-identity')
        const links = [...header.querySelectorAll('#site-nav a')]
        return {
          titleVisible:
            label.clientWidth > 0 &&
            label.getBoundingClientRect().right <= links[0].getBoundingClientRect().left,
          oneRow: links.every((link) => link.offsetWidth > 0 && link.offsetTop === links[0].offsetTop),
          fits: header.scrollWidth <= header.clientWidth + 1,
        }
      })
      assert.equal(await page.locator('.masthead .wordmark').isVisible(), true)
      assert.deepEqual(layout, { titleVisible: true, oneRow: true, fits: true }, `${lang} ${width}`)
    }
  }
})

test('ratings navigation goes directly to the board and preserves language', async (t) => {
  const { page } = await visit(t, '/?lang=zh#top', 1366)
  await page.locator('#site-nav button').click()
  const link = page.locator('#site-panel a').filter({ hasText: '题目评价' })
  assert.equal(await link.getAttribute('href'), '/?view=ratings&lang=zh')
  await link.click()
  await page.locator('.ratings-table').getByText('L-prime-weight').waitFor()
  await page.locator('.locale').click()
  await page.getByRole('heading', { name: 'Ratings', exact: true }).waitFor()
  await page.goto(base + '/?lang=en#top')
  await page.locator('#site-nav button').click()
  await page.locator('#site-panel[open]').getByRole('link', { name: 'Ratings', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#site-panel').waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '/problems/legendre/?lang=en#roadmap')
  await page.locator('.workspace-menu').click()
  await page.locator('#site-panel').getByRole('link', { name: 'Ratings', exact: true }).click()
  await page.locator('.ratings-table').getByText('L-prime-weight').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('view'), 'ratings')
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'en')
})

test('task ratings board shows 5-tier labels, ordered tasks, and lets signed-in users submit 5-star ratings', async (t) => {
  const { page } = await visit(t, '/ratings/?lang=zh', 1280)
  await page.getByRole('heading', { name: '题目评价', exact: true }).waitFor()
  for (const label of ['暂无评价', '评价颇多', '好评如潮', '褒贬不一', '差评如潮']) {
    await page.locator('.ratings-label-strip').getByText(label).waitFor()
  }
  await page.locator('.ratings-table').getByText('L-prime-weight').waitFor()
  await page.locator('.ratings-table').getByText('L-goldbach-unrated').waitFor()
  await page
    .locator('.ratings-table tr')
    .filter({ hasText: 'L-prime-weight' })
    .getByRole('button', { name: '去打分' })
    .click()
  const dialog = page.locator('#task-rating-dialog[open]')
  await dialog.waitFor()
  await dialog.getByRole('radio', { name: /5 星/ }).click()
  await dialog.locator('textarea').fill('表述清楚且依赖明确，很棒的题目！')
  await dialog.getByRole('button', { name: '提交评价' }).click()
  await dialog.getByText(/评价已提交/).waitFor()
  await dialog.getByRole('button', { name: '关闭' }).click()
  await page
    .locator('.ratings-table tr')
    .filter({ hasText: 'L-prime-weight' })
    .getByText('评价颇多')
    .waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
})

// Drive the real two-minute polling interval against deterministic snapshots.
async function pollingDesk(t, configure = () => {}, path = '/?lang=zh#lemmas') {
  const snapshots = []
  const board = structuredClone(overview)
  let currentTask = task
  const { page, requests } = await visit(
    t,
    path,
    1440,
    async (p) => {
      await p.clock.install()
      await p.route('**/api/overview?*', (route) => {
        snapshots.push(new URL(route.request().url()))
        return route.fulfill({ json: board })
      })
      await p.route('**/api/task?*', (route) =>
        currentTask ? route.fulfill({ json: currentTask }) : route.fulfill({ status: 404, json: {} }),
      )
      await configure(p, board)
    },
    (path) => path === '/api/task',
  )
  await page.locator('[data-track=prime]').waitFor()
  async function poll() {
    board.counts.attempts++
    const received = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/api/overview'))
    await page.clock.fastForward(120000)
    await received
    await page.waitForFunction(
      (n) =>
        (document.querySelector('main[data-attempts]')?.dataset.attempts ??
          document.querySelector('#count-attempts')?.textContent) === String(n),
      board.counts.attempts,
    )
  }
  return {
    board,
    page,
    requests,
    poll,
    snapshots,
    setTask(value) {
      currentTask = value
    },
  }
}

test('catalogue refresh preserves search, page, open detail and draft even if a task disappears', async (t) => {
  const { board, page, poll, snapshots, setTask } = await pollingDesk(t)
  await page.locator('.workspace-tabs a[href="#library"]').click()
  const filtered = page.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === 'prime')
  await page.locator('#lemma-search').fill('prime')
  await filtered
  await page.locator('.statement-link').click()
  await page.locator('.hard-flag-panel summary').click()
  const draft = page.locator('.hard-flag-form input').first()
  await draft.fill('尚未提交的草稿')
  await page.locator('input[name=model]').fill('human')
  await page.locator('textarea[name=evidence]').fill('supplement')
  board.catalogue_revision = 'catalogue-2'
  setTask({ ...task, statement: 'theorem refreshed : True := by trivial' })
  await poll()
  await page
    .locator('#lemma-detail-content pre')
    .getByText(/refreshed/)
    .waitFor({ timeout: 2500 })
  assert.equal(snapshots.length, 2)
  assert.equal(snapshots[1].searchParams.get('known_tracks'), 'tracks-1')
  assert.equal(await page.locator('#lemma-search').inputValue(), 'prime')
  assert.equal(await page.locator('#lemma-detail[open]').count(), 1)
  assert.equal(await draft.inputValue(), '尚未提交的草稿')
  assert.equal(await page.locator('input[name=model]').inputValue(), 'human')
  assert.equal(await page.locator('textarea[name=evidence]').inputValue(), 'supplement')
  await page.locator('#lemma-detail .detail-join button').waitFor()
  setTask(null)
  board.catalogue_revision = 'catalogue-3'
  await poll()
  await page.locator('#lemma-detail .load-error').waitFor()
  assert.ok(await page.locator('.hard-flag-form button').isDisabled())
  assert.equal(await page.locator('#lemma-detail .detail-join, #lemma-detail .verdict').count(), 0)
  assert.match(await page.locator('.detail-identity').innerText(), /上次加载/)
  assert.equal(await draft.inputValue(), '尚未提交的草稿')
  setTask(task)
  await page.locator('#lemma-detail .load-error button').click()
  await page.locator('#lemma-detail .load-error').waitFor({ state: 'hidden' })
  assert.equal(await draft.inputValue(), '尚未提交的草稿')
  assert.ok(await page.locator('.hard-flag-form button').isEnabled())
  await page.locator('#lemma-detail .detail-join button').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#lemma-next').click()
  await page.locator('#lemma-rows').getByText('L-page-two').waitFor()
  board.catalogue_revision = 'catalogue-4'
  await poll()
  await page.locator('#lemma-rows').getByText('L-page-two').waitFor()
})

async function pagedRankings(t, revision) {
  const pages = []
  const rows = Array.from({ length: 36 }, (_, i) => ({
    handle: 'guest-' + i,
    points: 100 - i,
    accepted: 3,
  }))
  const desk = await pollingDesk(t, async (p, data) => {
    if (revision) data.desk.rankings_revision = revision
    Object.assign(data.desk.rankings, { contributors: rows.length, all_time: rows.slice(0, 12) })
    await p.route('**/api/rankings?*', (route) => {
      if (new URL(route.request().url()).searchParams.has('scope')) return route.fallback()
      const offset = Number(new URL(route.request().url()).searchParams.get('offset'))
      pages.push(offset)
      return route.fulfill({
        json: {
          items: rows.slice(offset, offset + 12),
          total: rows.length,
          has_more: offset + 12 < rows.length,
        },
      })
    })
  })
  await openSection(desk.page, 'rankings')
  await desk.page.locator('#rankings-list .ranking-row').first().waitFor()
  return { ...desk, rows, pages }
}

test('cross-page ranking changes are reconciled when scrolling after a poll', async (t) => {
  const { page, poll, rows, pages } = await pagedRankings(t)
  const list = page.locator('#rankings-list')
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await list.getByText('@guest-23', { exact: true }).waitFor()
  rows[24].points = rows[23].points + 0.5
  rows.splice(23, 2, rows[24], rows[23])
  await poll()
  assert.deepEqual(pages, [12])
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await list.getByText('@guest-35', { exact: true }).waitFor()
  const visible = await list.locator('.ranking-row').allInnerTexts()
  assert.deepEqual(
    visible.map((text) => text.match(/@guest-\d+/)[0]),
    rows.map((r) => '@' + r.handle),
  )
})

test('a stable full ranking revision allows reuse of later pages after a poll', async (t) => {
  const { page, poll, pages } = await pagedRankings(t, 'full-1')
  const list = page.locator('#rankings-list')
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await list.getByText('@guest-23', { exact: true }).waitFor()
  await poll()
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await list.getByText('@guest-35', { exact: true }).waitFor()
  assert.deepEqual(pages, [12, 24])
})

test('unchanged ranking seed preserves pagination without replaying the second page', async (t) => {
  const { page, board, poll, pages } = await pagedRankings(t)
  const list = page.locator('#rankings-list')
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await list.getByText('@guest-23', { exact: true }).waitFor()
  const scroll = await list.evaluate((el) => el.scrollTop)
  await poll()
  await page.waitForLoadState('networkidle')
  assert.deepEqual(pages, [12])
  assert.equal(await list.locator('.ranking-row').count(), 24)
  assert.equal(await list.evaluate((el) => el.scrollTop), scroll)
  // Between polls, continuing a previously opened list checks freshness first.
  board.desk.rankings.all_time[0].handle = 'new-leader'
  await page.clock.fastForward(31000)
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await list.getByText('@new-leader').waitFor()
  await page.waitForLoadState('networkidle')
  assert.equal(await list.evaluate((el) => el.scrollTop), 0)
  assert.deepEqual(pages, [12])
})

test('malformed rankings fail locally and recover independently of the map and task filter', async (t) => {
  const { page, board, poll } = await pollingDesk(t, (p) =>
    p.addInitScript(() => {
      window.copies = []
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: (value) => window.copies.push(value) },
      })
    }),
  )
  await openSection(page, 'rankings')
  const copy = page.locator('#copy-rankings')
  await copy.click()
  const prompt = await page.locator('#rankings-prompt').textContent()
  assert.deepEqual(await page.evaluate(() => window.copies), [prompt])
  await openSection(page, 'library')
  await page.locator('#lemma-search').fill('prime')
  await openSection(page, 'rankings')
  delete board.desk.rankings.contributors
  await poll()
  await page.locator('#rankings .load-error').waitFor()
  await page.goBack()
  assert.equal(await page.locator('#lemma-search').inputValue(), 'prime')
  await openSection(page, 'lemmas')
  await page.locator('[data-track=prime]').waitFor()
  await openSection(page, 'rankings')
  board.desk.rankings.contributors = 1
  await page.locator('#rankings .load-error button').click()
  await page.locator('#rankings-list .ranking-row').waitFor()
  await copy.click()
  assert.deepEqual(await page.evaluate(() => window.copies), [prompt, prompt])
  await page.goBack()
  await page.goBack()
  assert.equal(await page.locator('#lemma-search').inputValue(), 'prime')
})

test('map and dialog share task details and update together after a hard flag', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh#route=prime')
  const detailCalls = () => requests.filter((u) => u.pathname === '/api/task').length
  await page.locator('[data-row]').click()
  await page.locator('.detail-inline pre').first().waitFor()
  await page.locator('.workspace-tabs a[href="#library"]').click()
  await page.locator('.statement-link').click()
  await page.locator('.hard-flag-panel summary').click()
  assert.equal(detailCalls(), 1)
  await page.locator('.hard-flag-form input').first().fill('同步测试')
  await page.locator('input[name=model]').fill('human')
  await page.locator('.hard-flag-form button').click()
  await page.locator('.hard-flag-banner').getByText('审核测试').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#lemma-detail').waitFor({ state: 'hidden' })
  await page.waitForURL((url) => url.hash === '#library')
  await page.goBack()
  await page.waitForURL((url) => url.hash === '#route=prime')
  await page.locator('[data-row]').click()
  await page.locator('.detail-inline .hard-flag-pending').waitFor()
  assert.equal(detailCalls(), 2)
})

test('track search and history page survive unrelated updates; a removed track returns to the map', async (t) => {
  const { page, board, poll, requests } = await pollingDesk(t)
  await page.locator('[data-track=prime]').click()
  await page.locator('[data-track=prime] .enter-small').click()
  const searched = page.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === 'prime')
  await page.locator('#track-search').fill('prime')
  await searched
  await poll()
  assert.equal(await page.locator('#track-search').inputValue(), 'prime')
  assert.equal(requests.filter((r) => r.pathname === '/api/records').length, 0)
  const log = await pollingDesk(t)
  await openSection(log.page, 'records')
  await log.page.locator('#record-next').click()
  await log.page.locator('[data-run="9/1"]').waitFor()
  const historyCount = () => log.requests.filter((r) => r.pathname === '/api/records').length
  const before = historyCount()
  log.board.results[0].run_id++
  await log.poll()
  assert.equal(await log.page.locator('[data-run="9/1"]').count(), 1)
  assert.equal(historyCount(), before)
  board.tracks_revision = 'tracks-2'
  board.tracks = [{ ...board.tracks[0], id: 'next' }]
  board.route_counts = { next: board.route_counts.prime }
  await poll()
  await page.locator('[data-track=next]').waitFor()
  assert.equal(new URL(page.url()).hash, '#lemmas')
})

test('a configurable desk can hide the map and ranking without losing its lemma list', async (t) => {
  const { page } = await visit(t, '/problems/new/?lang=en', 1280, async (p) => {
    await p.route('**/api/frontend/desks/new?*', (route) =>
      route.fulfill({
        json: {
          slug: 'new',
          title: 'New desk',
          routes: [],
          features: { rankings: false, researchMap: false },
        },
      }),
    )
  })
  await page.locator('#page-title').getByText('New desk').waitFor()
  await page.locator('.desk-disclosure summary').click()
  await page.locator('.statement-link').waitFor()
  assert.equal(await page.locator('#rankings, #research-map-v4').count(), 0)
  assert.equal(await page.locator('#site-nav a[href="#rankings"]').count(), 0)
})

test('a failing map renderer leaves search, rankings and navigation available and can recover', async (t) => {
  const { page, board, poll } = await pollingDesk(t)
  const good = board.tracks
  board.tracks = [null]
  await poll()
  await page.locator('#lemmas .load-error').waitFor()
  assert.equal(await page.locator('#site-nav').count(), 1)
  await openSection(page, 'rankings')
  await page.locator('#rankings-list .ranking-row').waitFor()
  await openSection(page, 'library')
  await page.locator('.statement-link').waitFor()
  await openSection(page, 'lemmas')
  board.tracks = good
  await page.locator('#lemmas .load-error button').click()
  await page.locator('[data-track=prime]').waitFor()
  await openSection(page, 'library')
  assert.ok(await page.locator('.statement-link').isVisible())
})

test('claim swaps refresh the open route and detail even when route totals are unchanged', async (t) => {
  let claimed = 'A'
  const { page, board, poll, setTask } = await pollingDesk(t, (p) =>
    p.route('**/api/task-page?*', (route) => {
      const gaps = ['A', 'B'].map((id) => ({
        ...task,
        id,
        role: 'lemma',
        assignment: id === claimed ? 'working' : null,
      }))
      return route.fulfill({ json: { gaps, page: 1, total: 2 } })
    }),
  )
  await page.locator('[data-track=prime]').click()
  await page.locator('[data-track=prime] .enter-small').click()
  const a = page.locator('[data-row=A] .state')
  const b = page.locator('[data-row=B] .state')
  await a.waitFor()
  assert.match(await a.innerText(), /处理中/)
  assert.match(await b.innerText(), /可领取/)
  setTask({ ...task, id: 'B' })
  await b.click()
  await page.locator('.detail-inline pre').first().waitFor()
  claimed = 'B'
  board.desk.sessions++
  setTask({ ...task, id: 'B', assignment: 'working', statement: 'theorem changed : True := by trivial' })
  await poll()
  // The overview response can arrive before the refreshed task rows render.
  await a.filter({ hasText: /可领取/ }).waitFor()
  await b.filter({ hasText: /处理中/ }).waitFor()
  assert.match(await a.innerText(), /可领取/)
  assert.match(await b.innerText(), /处理中/)
  await page
    .locator('.detail-inline pre')
    .getByText(/changed/)
    .waitFor()
})

const scopedDesk = '/problems/legendre/?lang=zh#lemmas'

test('a removed program clears only that filter and resets pagination', async (t) => {
  let program = 'foundation'
  const { page, board, poll, requests } = await pollingDesk(
    t,
    (p) =>
      p.route('**/api/frontend/desks/legendre?*', (route) =>
        route.fulfill({
          json: { slug: 'legendre', title: 'Legendre', routes: [{ id: program, title: program, total: 25 }] },
        }),
      ),
    scopedDesk,
  )
  await page.locator('.rm-fields').selectOption('foundation')
  await page.locator('.desk-disclosure summary').click()
  await page.locator('#lemma-state').selectOption('available')
  const filtered = page.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === 'prime')
  await page.locator('#lemma-search').fill('prime')
  await filtered
  await page.locator('#lemma-next').click()
  await page.locator('#lemma-rows').getByText('L-page-two').waitFor()
  const lastPage = () => requests.filter((r) => r.pathname.endsWith('/api/task-page')).at(-1).searchParams
  assert.equal(lastPage().get('program'), 'foundation')
  program = 'replacement'
  board.catalogue_revision = 'catalogue-2'
  board.route_counts.prime = { replacement: board.route_counts.prime.foundation }
  board.program_counts = { replacement: board.program_counts.foundation }
  await poll()
  await page.locator('.rm-fields option[value=replacement]').waitFor({ state: 'attached' })
  assert.equal(await page.locator('.rm-fields').inputValue(), '')
  await page.waitForLoadState('networkidle')
  assert.equal(lastPage().get('program'), '')
  assert.equal(lastPage().get('q'), 'prime')
  assert.equal(lastPage().get('state'), 'available')
  assert.equal(lastPage().get('page'), '1')
  await page.locator('[data-track=prime]').waitFor()
})

test('desk profile keeps the current board and recovers after a temporary refresh failure', async (t) => {
  let calls = 0
  const { page, board, poll } = await pollingDesk(
    t,
    (p) =>
      p.route('**/api/frontend/desks/legendre?*', (route) => {
        calls++
        if (calls === 2 || calls === 4) return route.fulfill({ status: 503, json: {} })
        return route.fulfill({ json: { slug: 'legendre', title: 'Title ' + calls, routes: [] } })
      }),
    scopedDesk,
  )
  await page.locator('.desk-disclosure summary').click()
  await page.locator('#lemma-search').fill('prime')
  board.catalogue_revision = 'catalogue-2'
  await poll()
  await page.locator('.load-error button').waitFor()
  assert.equal(calls, 2)
  assert.match(await page.locator('#page-title').innerText(), /Title 1/)
  await assertPageTitle(page, 'Title 1')
  assert.equal(await page.locator('.load-error button').count(), 1)
  await poll()
  await page.locator('#page-title').getByText('Title 3').waitFor()
  assert.equal(await page.locator('.load-error').count(), 0)
  board.catalogue_revision = 'catalogue-3'
  await poll()
  await page.locator('.load-error button').click()
  await page.locator('#page-title').getByText('Title 5').waitFor()
  await assertPageTitle(page, 'Title 5')
  assert.equal(await page.locator('#lemma-search').inputValue(), 'prime')
})

test('background route refresh keeps the expanded task and search, then recovers on retry', async (t) => {
  let offline = false
  const { page, poll } = await pollingDesk(t, (p) =>
    p.route('**/api/task-page?*', (route) =>
      offline ? route.fulfill({ status: 503, json: {} }) : route.fallback(),
    ),
  )
  const view = page.locator('#map-route-view')
  await page.locator('[data-track=prime] .enter-small').click()
  const filtered = page.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === 'prime')
  await view.locator('#track-search').fill('prime')
  await filtered
  await view.locator('[data-row]').click()
  const detail = view.locator('.detail-inline pre').first()
  await detail.waitFor()
  const original = await detail.elementHandle()
  offline = true
  await poll()
  await view.getByText(/正在显示上次获取的数据/).waitFor({ timeout: 4000 })
  assert.equal(await original.evaluate((el) => el.isConnected), true)
  assert.equal(await view.locator('#track-search').inputValue(), 'prime')
  assert.equal(await view.locator('[data-row]').count(), 1)
  offline = false
  await view.getByRole('button', { name: '重试' }).click()
  await view.locator('.load-error').waitFor({ state: 'hidden' })
  await detail.waitFor()
  assert.equal(await view.locator('#track-search').inputValue(), 'prime')
  offline = true
  await poll()
  await view.locator('.load-error').waitFor()
  offline = false
  await poll()
  await view.locator('.load-error').waitFor({ state: 'hidden' })
  await detail.waitFor()
  assert.equal(await view.locator('#track-search').inputValue(), 'prime')
})

test('initial route failure still offers retry without showing another query’s rows', async (t) => {
  let offline = true
  const { page } = await pollingDesk(t, (p) =>
    p.route('**/api/task-page?*', (route) =>
      offline ? route.fulfill({ status: 503, json: {} }) : route.fallback(),
    ),
  )
  await page.locator('[data-track=prime] .enter-small').click()
  const view = page.locator('#map-route-view')
  const retry = view.getByRole('button', { name: '重试' })
  await retry.waitFor()
  assert.equal(await view.locator('[data-row]').count(), 0)
  offline = false
  await retry.click()
  await view.locator('[data-row]').waitFor()
})

test('search results keep keyboard focus across polls, reordering and temporary errors', async (t) => {
  let offline = false
  const second = { ...task, id: 'L-another' }
  const gaps = [task, second]
  const { page, poll } = await pollingDesk(t, (p) =>
    p.route('**/api/task-page?*', (route) =>
      offline
        ? route.fulfill({ status: 503, json: {} })
        : route.fulfill({ json: { gaps, page: 1, total: gaps.length } }),
    ),
  )
  await page.locator('#rm-search').fill('prime')
  const result = page.locator('[data-result-gap="L-prime-weight"]')
  await result.focus()
  const focused = () => result.evaluate((el) => document.activeElement === el)
  await poll()
  await page.waitForLoadState('networkidle')
  assert.equal(await focused(), true)
  gaps.reverse()
  await poll()
  await page.waitForFunction(
    () => document.querySelector('[data-result-gap]')?.dataset.resultGap === 'L-another',
  )
  assert.equal(await focused(), true)
  offline = true
  await poll()
  const error = page.locator('#rm-search-results .load-error')
  await error.waitFor({ timeout: 4000 })
  assert.equal(await focused(), true)
  offline = false
  await poll()
  await error.waitFor({ state: 'hidden' })
  assert.equal(await focused(), true)
})

test('research highlights target the existing catalogue and all published records are indexed', async (t) => {
  const papers = Array.from({ length: 13 }, (_, i) => ({
    id: String(i),
    title: 'Result ' + i,
    authors: ['Ada'],
    source: 'arxiv',
    external_id: '2612.02559',
    url: 'https://arxiv.org/abs/2612.02559',
    grade: i === 12 ? 'SSR' : 'SR',
    abstract: 'Exact result ' + i,
  }))
  const { page } = await visit(t, '/?view=papers&lang=zh#paper-3132', 390, async (p) => {
    await p.route('**/api/frontend/papers*', (r) => r.fulfill({ json: { papers } }))
  })
  await page.locator('#paper-3132').waitFor()
  const records = JSON.parse(
    await page.locator('script[type="application/ld+json"]').textContent(),
  ).mainEntity
  assert.equal(records.numberOfItems, 13)
  assert.equal(records.itemListElement[12].item.abstract, 'Exact result 12')
  assert.equal(
    await page.locator('link[rel=canonical]').getAttribute('href'),
    'https://www.goldbach.tech/papers',
  )
  assert.equal(await page.locator('.paper-library a[href="/papers"]').count(), 0)
  assert.equal(await page.locator('.paper-entry').count(), 1)
})

test('paper library filters alternate sources on mobile and hides controls for visitors', async (t) => {
  const { page } = await visit(t, '/?view=papers&lang=zh', 390, async (p) => {
    await p.route('**/api/frontend/papers*', (r) =>
      r.fulfill({
        json: {
          papers: [
            {
              id: 'one',
              title: 'A proof',
              authors: ['Ada'],
              abstract: 'Formula $x^2$',
              source: 'arxiv',
              external_id: '2612.02559',
              url: 'https://arxiv.org/abs/2612.02559',
              related: ['https://zenodo.org/records/24603388'],
            },
          ],
        },
      }),
    )
  })
  await page.getByRole('link', { name: 'A proof' }).waitFor()
  assert.ok((await page.locator('select').boundingBox()).width >= 130)
  await page.locator('select').selectOption('zenodo')
  await page.getByText('展开摘要').click()
  await page.getByRole('dialog').getByText('关闭').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await page.getByText('论文设置').count(), 0)
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  await page.locator('input[type=search]').fill('missing')
  await page.getByText('没有符合条件的论文。').waitFor()
})

test('my proofs view resolves the linked account, filters and opens details', async (t) => {
  const ready = {
    state: 'ready',
    handle: 'octocat',
    fetched_at: 1,
    accepted_count: 2,
    items: [
      {
        task_id: 'L-1',
        desk: 'goldbach',
        module: 'Goldbach/One.lean',
        file: 'Goldbach/One.lean',
        points: 12,
        points_awarded: 7,
        rarity: 'SSR',
        power: 64,
        plain: { zh: '素数甲', en: 'Prime alpha' },
        brief: { zh: '证明要点甲', en: 'Brief alpha' },
        statement: 'theorem one : True := by trivial',
        source: 'arxiv:1',
        route_id: 'route-a',
        program: 'foundation',
        role: 'lemma',
        challenge_only: false,
        imports: ['Mathlib'],
        depends_on: [],
        author_handle: 'author',
        submission: {
          id: 'sub-1',
          kind: 'prove',
          model: 'model-x',
          harness: 'codex',
          harness_version: '1.2',
          created_at: 100,
          finished_at: 120,
          elapsed_ms: 9000,
          file_count: 2,
          total_bytes: 1234,
        },
      },
      {
        task_id: 'L-2',
        desk: 'bsd',
        module: 'BSD/Two.lean',
        file: 'BSD/Two.lean',
        points: 5,
        points_awarded: 3,
        rarity: 'R',
        power: 20,
        plain: { zh: '椭圆曲线', en: 'Elliptic curve' },
        brief: { zh: '', en: '' },
        statement: 'theorem two : True := by trivial',
        submission: { id: 'sub-2', model: '', harness: '', created_at: 110, finished_at: 110 },
      },
    ],
  }
  const stats = { accepted: 2, desks: 2, points: 10, highest: 'SSR', grades: { SSR: 1, R: 1 }, desk_counts: { goldbach: 1, bsd: 1 } }
  const { page } = await visit(t, '/?view=my-proofs&lang=zh', 1280, async (p) => {
    await p.route('**/api/frontend/my-proofs*', (r) => {
      const url = new URL(r.request().url())
      const grade = url.searchParams.get('grade')
      const desk = url.searchParams.get('desk')
      const query = (url.searchParams.get('q') || '').trim().toLowerCase()
      const pageNo = Number(url.searchParams.get('page') || 1)
      const limit = Number(url.searchParams.get('limit') || 36)
      let items = ready.items.filter((item) => {
        if (grade === 'none' && item.rarity) return false
        if (grade && grade !== 'none' && (item.rarity || '') !== grade) return false
        if (desk && item.desk !== desk) return false
        if (!query) return true
        return [
          item.task_id, item.module, item.desk, item.plain?.zh, item.plain?.en,
          item.brief?.zh, item.brief?.en, item.statement,
        ].join(' ').toLowerCase().includes(query)
      })
      const total = items.length
      const pages = total ? Math.ceil(total / limit) : 0
      const current = pages ? Math.min(pageNo, pages) : 1
      items = items.slice((current - 1) * limit, current * limit)
      return r.fulfill({ json: { ...ready, total, page: current, limit, pages, stats, items } })
    })
    // An active hourly board is normally selected first. Personal standings link to all time.
    const data = structuredClone(overview)
    const entry = { handle: ready.handle, points: 10, accepted: 2 }
    data.desk.rankings.hour = [{ handle: 'hour-only', points: 5, accepted: 1 }]
    data.desk.rankings.all_time = [entry]
    await p.route('**/api/overview?*', (r) => r.fulfill({ json: data }))
    await p.route('**/api/rankings?*', (r) => {
      const params = new URL(r.request().url()).searchParams
      if (params.get('scope') !== 'site' || params.get('mode') !== 'all_time') return r.fallback()
      return r.fulfill({ json: { items: [{ handle: 'site-leader', points: 42 }, entry], total: 2 } })
    })
  })
  await page.getByRole('heading', { name: '我的成果' }).waitFor()
  await page.locator('.workspace-primary a[href*="view=my-proofs"][aria-current="page"]').waitFor()
  await page.locator('.paper-grid article').first().waitFor()
  assert.equal(await page.locator('.paper-grid article').count(), 2)
  assert.equal(await page.locator('.mp-stat b').first().textContent(), '2')
  await page.locator('.tier-bar button[data-grade="SSR"]').click()
  await page.waitForFunction(() => document.querySelectorAll('.paper-grid article').length === 1)
  assert.equal(await page.locator('.paper-grid article').count(), 1)
  await page.locator('.tier-bar button[data-grade="all"]').click()
  await page.waitForFunction(() => document.querySelectorAll('.paper-grid article').length === 2)
  assert.equal(await page.locator('dialog.paper-detail').count(), 0)
  await page.getByRole('button', { name: '展开详情' }).first().click()
  const dialog = page.locator('dialog.paper-detail[open]')
  await dialog.waitFor()
  assert.match(await dialog.innerText(), /Goldbach\/One\.lean/)
  assert.match(await dialog.innerText(), /theorem one/)
  await dialog.getByRole('button', { name: '关闭 ×' }).click()
  await page.locator('dialog.paper-detail').waitFor({ state: 'detached' })
  await page.locator('input[type=search]').fill('missing')
  await page.locator('.mp-empty').waitFor()
  for (const [board, mode, rank] of [
    ['rankings', 'data-ranking-mode', 1],
    ['site-rankings', 'data-site-mode', 2],
  ]) {
    const link = page.locator(`.mp-rankings a[href$="#${board}"]`)
    await link.locator('..').getByText(`第 ${rank} 名`, { exact: true }).waitFor()
    await link.click()
    await waitForSection(page, board)
    assert.equal(new URL(page.url()).searchParams.get('lang'), 'zh')
    assert.equal(new URL(page.url()).hash, '#' + board)
    await page.locator(`#${board} [${mode}=all_time][aria-pressed=true]`).waitFor()
    await page.locator(`#${board}-list .ranking-row[data-rank="${rank}"]`).getByText('@octocat').waitFor()
    await page.goBack()
    await page.locator('.mp-rankings').waitFor()
  }
})

test('my proofs paginates a large accepted list through the server', async (t) => {
  const items = Array.from({ length: 41 }, (_, index) => ({
    task_id: 'L-' + (41 - index),
    desk: index % 2 ? 'bsd' : 'goldbach',
    module: 'M' + index,
    file: 'M' + index,
    points: 1,
    points_awarded: 1,
    rarity: index < 3 ? 'UR' : 'R',
    power: 67 - index,
    plain: { zh: '题目' + index, en: 'Proof ' + index },
    brief: { zh: '', en: '' },
    statement: 'theorem t' + index + ' : True := by trivial',
    submission: { id: 'sub-' + index, created_at: 100 - index, finished_at: 100 - index },
  }))
  const stats = {
    accepted: 41, desks: 2, points: 41, highest: 'UR',
    grades: { UR: 3, R: 38 }, desk_counts: { goldbach: 21, bsd: 20 },
  }
  const pagesSeen = []
  const { page } = await visit(t, '/?view=my-proofs&lang=zh', 1280, (p) =>
    p.route('**/api/frontend/my-proofs*', (r) => {
      const url = new URL(r.request().url())
      const pageNo = Number(url.searchParams.get('page') || 1)
      const limit = Number(url.searchParams.get('limit') || 36)
      const grade = url.searchParams.get('grade')
      pagesSeen.push({ page: pageNo, limit, grade })
      let list = grade ? items.filter((item) => item.rarity === grade) : items
      const total = list.length
      const pages = total ? Math.ceil(total / limit) : 0
      const current = pages ? Math.min(pageNo, pages) : 1
      list = list.slice((current - 1) * limit, current * limit)
      return r.fulfill({
        json: {
          state: 'ready', handle: 'octocat', fetched_at: 1, accepted_count: 41,
          total, page: current, limit, pages, stats, items: list,
        },
      })
    }),
  )
  await page.locator('.paper-grid article').first().waitFor()
  assert.equal(await page.locator('.paper-grid article').count(), 36)
  assert.equal(await page.locator('dialog.paper-detail').count(), 0)
  await page.locator('.mp-pages span').filter({ hasText: '1 / 2' }).waitFor()
  await page.locator('.mp-pages button').filter({ hasText: '下一页' }).click()
  await page.locator('.mp-pages span').filter({ hasText: '2 / 2' }).waitFor()
  assert.equal(await page.locator('.paper-grid article').count(), 5)
  await page.locator('.tier-bar button[data-grade="UR"]').click()
  await page.locator('.mp-count').filter({ hasText: '显示 3 / 41' }).waitFor()
  assert.equal(await page.locator('.paper-grid article').count(), 3)
  assert.deepEqual(pagesSeen.map((entry) => [entry.page, entry.limit]), [[1, 36], [2, 36], [1, 36]])
  assert.equal(pagesSeen.at(-1).grade, 'UR')
})

test('my proofs falls back to manual GitHub username with a binding link', async (t) => {
  const ready = {
    state: 'public',
    handle: 'octocat',
    fetched_at: 1,
    accepted_count: 1,
    items: [
      {
        task_id: 'L-1',
        desk: 'goldbach',
        module: 'Goldbach/One.lean',
        file: 'Goldbach/One.lean',
        points: 12,
        points_awarded: 7,
        rarity: 'SSR',
        power: 64,
        plain: { zh: '素数甲', en: 'Prime alpha' },
        brief: { zh: '证明要点甲', en: 'Brief alpha' },
        statement: 'theorem one : True := by trivial',
        submission: { id: 'sub-1', model: '', harness: '', created_at: 100, finished_at: 120 },
      },
    ],
  }
  const { page } = await visit(t, '/?view=my-proofs&lang=zh', 1280, (p) =>
    p.route('**/api/frontend/my-proofs*', (r) => {
      const handle = new URL(r.request().url()).searchParams.get('handle')
      if (handle === 'octocat') {
        return r.fulfill({
          json: {
            ...ready, total: 1, page: 1, limit: 200, pages: 1,
            stats: { accepted: 1, desks: 1, points: 7, highest: 'SSR', grades: { SSR: 1 }, desk_counts: { goldbach: 1 } },
          },
        })
      }
      return r.fulfill({
        json: {
          state: 'link', handle: '', fetched_at: 1, accepted_count: 0, total: 0,
          page: 1, limit: 200, pages: 0,
          stats: { accepted: 0, desks: 0, points: 0, highest: '', grades: {}, desk_counts: {} }, items: [],
        },
      })
    }),
  )
  await page.locator('.mp-login').waitFor()
  const bind = page.locator('.mp-login a[href="/auth/zhihu?lang=zh&next=my-proofs"]')
  await bind.waitFor()
  assert.match(await bind.innerText(), /绑定 GitHub/)
  await page.locator('#mp-handle-input').fill('bad-')
  await page.locator('.mp-handle-form button[type=submit]').click()
  await page.locator('.mp-error-text').waitFor()
  await page.locator('#mp-handle-input').fill('octocat')
  await page.locator('.mp-handle-form button[type=submit]').click()
  await page.locator('.paper-grid article').first().waitFor()
  assert.match(page.url(), /handle=octocat/)
  await page.getByRole('button', { name: '查看我的成果' }).click()
  await page.locator('.mp-login').waitFor()
})

test('paper admin previews a link and submits with the session CSRF', async (t) => {
  let saved = false
  const { page } = await visit(t, '/?view=settings&tab=papers&lang=zh', 1200, async (p) => {
    await p.route('**/auth/zhihu/sponsors/library*', (r) => {
      const params = new URLSearchParams(r.request().postData() || '')
      if (params.get('action') === 'preview')
        return r.fulfill({ json: { paper: { title: 'Preview', authors: ['Ada'], abstract: 'Summary' } } })
      if (params.get('action') === 'save')
        saved =
          params.get('grade') === 'SSR' &&
          params.get('csrf') === 'fixture' &&
          params.get('url') === 'https://zenodo.org/records/123'
      return r.fulfill({ json: { papers: [], csrf: 'fixture', role: 'admin' } })
    })
  })
  await page.getByText('添加论文').click()
  await page.locator('input[type=url]').fill('https://zenodo.org/records/123')
  await page.getByLabel('论文评级').selectOption('SSR')
  await page.locator('.paper-grade-editor .paper-badge').getByText('里程碑式突破').waitFor()
  await page.getByText('自动解析').click()
  await page.getByText('Preview', { exact: true }).waitFor()
  await page.getByText('确认保存').click()
  await page.getByText('已保存').waitFor()
  assert.equal(saved, true)
})

test('a non-root paper admin can reorder peers and change a published grade', async (t) => {
  const papers = ['First', 'Second'].map((title, i) => ({
    id: String(i + 1),
    revision: 1,
    source: 'github',
    external_id: 'org/repo' + i,
    title,
    authors: ['Team'],
    url: 'https://github.com/org/repo' + i,
    status: 'published',
    grade: 'SR',
    pinned: false,
  }))
  const calls = []
  const { page } = await visit(t, '/?view=settings&tab=papers&lang=zh', 390, async (p) => {
    await p.route('**/auth/zhihu/sponsors/library*', (r) => {
      const body = Object.fromEntries(new URLSearchParams(r.request().postData() || ''))
      if (body.action) {
        calls.push(body)
        if (body.action === 'reorder') papers.reverse()
        else papers[0].grade = body.grade
      }
      return r.fulfill({ json: { papers, csrf: 'fixture', role: 'admin' } })
    })
  })
  await page.getByRole('button', { name: '↓ 下移' }).first().click()
  await page.locator('article').first().getByText('Second').waitFor()
  assert.equal(calls[0].target, '2')
  await page.getByLabel('论文评级').first().selectOption('EX')
  await page.locator('article[data-grade=EX]').waitFor()
  assert.equal(calls[1].grade, 'EX')
  assert.equal(calls[1].status, 'published')
  await page.getByRole('button', { name: 'SR', exact: true }).click()
  assert.equal(await page.locator('article').count(), 1)
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
})

test('graded cards form a responsive gallery and the full abstract opens separately', async (t) => {
  const papers = ['SSR', 'SR', 'R', 'C'].map((grade, i) => ({
    grade,
    id: String(i),
    title: i === 1 ? 'A long mathematical research title '.repeat(4) : 'Paper ' + i,
    authors: ['Community'],
    abstract: 'Long abstract. '.repeat(100),
    source: 'github',
    external_id: 'org/paper' + i,
    url: 'https://github.com/org/paper' + i,
  }))
  const { page } = await visit(t, '/?view=papers&lang=zh', 1280, (p) =>
    p.route('**/api/frontend/papers*', (r) => r.fulfill({ json: { papers } })),
  )
  const cards = page.locator('.paper-grid article')
  await cards.first().waitFor()
  assert.equal(await page.locator('.paper-deal').count(), 0)
  await page.getByRole('heading', { name: '科研成果' }).waitFor()
  assert.equal(
    await cards
      .first()
      .locator('.paper-badge')
      .evaluate((el) => el.offsetHeight),
    138,
  )
  for (const [width, count] of [
    [1800, 3],
    [1280, 3],
    [820, 2],
    [390, 1],
  ]) {
    await page.setViewportSize({ width, height: 900 })
    assert.equal(
      await cards.evaluateAll((nodes) => nodes.filter((n) => n.offsetTop === nodes[0].offsetTop).length),
      count,
    )
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.waitForFunction(() => Number(document.querySelector('.paper-excerpt').style.webkitLineClamp) > 4)
  const lines = await page
    .locator('.paper-excerpt')
    .evaluateAll((nodes) => nodes.map((n) => Number(n.style.webkitLineClamp)))
  assert.ok(lines[0] > lines[1])
  await page.setViewportSize({ width: 390, height: 900 })
  await page.waitForFunction(
    () => Number(document.querySelector('.paper-excerpt').style.webkitLineClamp) === 4,
  )
  await page.getByText('展开摘要').first().click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
})

test('Research Results deals visible cards once in order and allows immediate interaction', async (t) => {
  const { page } = await visit(t, '/?view=papers&lang=en', 1280, async (p) => {
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.addInitScript(() => {
      window.dealt = []
      document.addEventListener('animationstart', (e) => {
        if (e.animationName === 'paper-deal') window.dealt.push(e.target.querySelector('h2').textContent)
      })
    })
    const papers = ['SSR', 'SR', 'R'].map((grade, i) => ({
      id: String(i),
      title: 'Paper ' + i,
      authors: ['Community'],
      grade,
      external_id: 'org/paper' + i,
      source: 'github',
      url: 'https://github.com/org/paper' + i,
    }))
    await p.route('**/api/frontend/papers*', (r) => r.fulfill({ json: { papers } }))
  })
  await page.getByRole('heading', { name: 'Research Results' }).waitFor()
  await page.waitForFunction(() => window.dealt.length === 3)
  assert.deepEqual(await page.evaluate(() => window.dealt), ['Paper 0', 'Paper 1', 'Paper 2'])
  await page.getByRole('button', { name: 'SSR', exact: true }).click()
  assert.equal(await page.locator('.paper-grid article').count(), 1)
  assert.equal(await page.locator('.paper-deal').count(), 0)
})

test('admins grant exact Zhihu UIDs and resolve unmatched profile invitations', async (t) => {
  const uid = '817512398918406145'
  const url = 'https://www.zhihu.com/people/example'
  let pending = false
  const sent = []
  const { page } = await visit(t, '/?view=settings&tab=members&lang=zh', 390, async (p) => {
    p.on('dialog', (d) => d.accept())
    await p.route('**/auth/zhihu/sponsors/library*', (r) => {
      if (r.request().method() === 'POST') {
        const fields = Object.fromEntries(new URLSearchParams(r.request().postData()))
        sent.push(fields)
        pending = fields.target === url
        return r.fulfill({ json: { ok: true, granted: !pending } })
      }
      return r.fulfill({
        json: {
          role: 'admin',
          csrf: 'test',
          members: [],
          invites: pending ? [url] : [],
          bindable: pending ? [url] : [],
        },
      })
    })
  })
  const target = page.getByLabel('Zhihu', { exact: true })
  const add = page.getByRole('button', { name: '添加管理员' })
  await target.fill(uid)
  await add.click()
  await page.getByText(/管理员权限已生效/).waitFor()
  await target.fill(url)
  await add.click()
  await page.getByPlaceholder('补填知乎 UID').fill('42')
  await page.getByRole('button', { name: '确认授权' }).click()
  await page.getByText(/管理员权限已生效/).waitFor()
  assert.deepEqual(
    sent.map((f) => [f.action, f.target, f.pending, f.csrf]),
    [
      ['invite', uid, undefined, 'test'],
      ['invite', url, undefined, 'test'],
      ['invite', '42', url, 'test'],
    ],
  )
})

test('tasks display battle-rating card tiers, 5D breakdown panel, and filter by rarity', async (t) => {
  const { page } = await visit(t, '/?lang=zh#library')
  const chip = page.locator('#lemma-rows .battle-tier-SSR').first()
  await chip.waitFor()
  assert.match(await chip.innerText(), /SSR/)
  assert.match(await chip.innerText(), /64/)

  await page.locator('#lemma-rarity').selectOption('UR')
  await page.locator('#lemma-rows').getByText('没有匹配的引理。').waitFor()
  await page.locator('#lemma-rarity').selectOption('SSR')
  await page.locator('#lemma-rows .battle-tier-SSR').first().waitFor()
  await page.waitForURL((url) => url.hash === '#library?rarity=SSR')

  await page.locator('.statement-link').first().click()
  const panel = page.locator('#lemma-detail-content .battle-panel-SSR')
  await panel.waitFor()
  const panelText = await panel.innerText()
  assert.match(panelText, /综合战力 64/)
  assert.match(panelText, /攻克即解锁此卡/)
  assert.equal(await panel.locator('.battle-dim-cell').count(), 5)
  await page.keyboard.press('Escape')
  await page.waitForURL((url) => url.hash === '#library?rarity=SSR')

  await page.goto(new URL('/ratings/?lang=zh', page.url()).href)
  await page.locator('.ratings-table .battle-tier-SSR').first().waitFor()
  await page.locator('.ratings-table .battle-tier-R').first().waitFor()
  await page.getByLabel('筛选卡牌等级').selectOption('SSR')
  await page.locator('.ratings-table .battle-tier-R').waitFor({ state: 'detached' })
  await page.locator('.ratings-table .battle-tier-SSR').waitFor()
  assert.equal(await page.locator('.ratings-table tbody tr').count(), 1)
})

test('map keeps card tiers and rating labels when the average is unavailable', async (t) => {
  const gap = { ...task, rating_summary: { rating_count: 1, avg_stars: null, label_key: 'mixed' } }
  const { page } = await visit(t, '/?lang=en#route=prime', 1280, (p) =>
    p.route('**/api/task-page?*', (route) =>
      route.fulfill({ json: { gaps: [gap], page: 1, total: 1, has_edges: false } }),
    ),
  )
  const row = page.locator('[data-row]')
  await row.locator('.battle-tier-SSR').waitFor()
  assert.equal(await row.locator('.rating-chip-mixed').innerText(), 'Mixed')
  assert.equal(await row.locator('.rating-chip-score').count(), 0)
  await row.click()
  await page.locator('.detail-inline .battle-tier-SSR').waitFor()
})

test('a missing average is not presented as zero stars on the ratings board', async (t) => {
  const item = {
    desk: 'goldbach',
    task_id: task.id,
    rating_summary: { rating_count: 1, avg_stars: null, label_key: 'mixed' },
    battle_rating: task.battle_rating,
  }
  const { page } = await visit(t, '/?view=ratings&lang=en', 390, (p) =>
    p.route('**/api/v1/task-ratings/board?*', (route) =>
      route.fulfill({ json: { total: 1, items: [item] } }),
    ),
  )
  const row = page.locator('.ratings-table tbody tr')
  await row.locator('.battle-tier-SSR').waitFor()
  assert.equal(await row.locator('.rating-stars-meta').innerText(), '—')
  assert.equal(await row.locator('.rating-stars-row').getAttribute('aria-label'), 'Average unavailable')
  assert.equal(await row.locator('.rating-chip-mixed').innerText(), 'Mixed')
})

test('ratings jump through large result sets and reset only when the search changes', async (t) => {
  const { page } = await visit(t, '/ratings/?lang=en', 390, async (p) => {
    await p.clock.install()
    await p.route('**/api/v1/task-ratings/board?*', (route) => {
      const params = new URL(route.request().url()).searchParams
      const limit = Number(params.get('limit'))
      const current = 1 + Number(params.get('offset')) / limit
      const item = { desk: 'goldbach', task_id: (params.get('q') || 'all') + '-' + current }
      return route.fulfill({ json: { total: 10000 * limit, items: [item] } })
    })
  })
  const pager = page.locator('#ratings-pages')
  const jump = pager.locator('input[inputmode=numeric]')
  await jump.waitFor()
  await page.clock.runFor(300)
  assert.equal(await pager.locator('option').count(), 0)
  await jump.fill('10000')
  await jump.press('Enter')
  const row = page.locator('.rating-task-id')
  await row.getByText('all-10000').waitFor()
  const search = page.locator('.ratings-search-box input')
  await search.fill('  ')
  await page.clock.runFor(300)
  assert.equal(await row.innerText(), 'all-10000')
  assert.equal(await jump.inputValue(), '10000')
  await search.fill(' prime ')
  await page.clock.runFor(300)
  await row.getByText('prime-1').waitFor()
  assert.equal(await jump.inputValue(), '1')
})

test('ratings never offer stale tasks while a tier or power order is loading', async (t) => {
  let release
  const delay = new Promise((resolve) => {
    release = resolve
  })
  const { page, requests } = await visit(t, '/?view=ratings&lang=en', 390, async (p) => {
    await p.route('**/api/v1/task-ratings/board?*', async (route) => {
      if (new URL(route.request().url()).searchParams.has('rarity')) await delay
      return route.fallback()
    })
  })
  const rows = page.locator('.ratings-table tbody tr')
  await rows.nth(1).waitFor()
  await page.getByLabel('Filter by card tier').selectOption('SSR')
  await page.locator('.ratings-page .is-loading').waitFor()
  assert.equal(await rows.count(), 0)
  assert.equal(await page.getByLabel('Filter by card tier').inputValue(), 'SSR')
  release()
  await rows.locator('.battle-tier-SSR').waitFor()
  const ordered = page.waitForResponse((r) => new URL(r.url()).searchParams.get('sort') === 'power_desc')
  await page.getByLabel('Sort order').selectOption('power_desc')
  await ordered
  await rows.locator('.battle-tier-SSR').waitFor()
  const board = requests.filter((r) => r.pathname.endsWith('/task-ratings/board')).at(-1)
  assert.equal(board.searchParams.get('rarity'), 'SSR')
  assert.equal(board.searchParams.get('offset'), '0')
  await rows.locator('button').click()
  const dialog = page.locator('#task-rating-dialog[open]')
  await dialog.locator('.battle-panel-SSR').waitFor()
  assert.equal(await dialog.locator('.battle-dim-cell').count(), 5)
  assert.match(await dialog.locator('.rating-dist-split').innerText(), /^1 rating ·/)
})

test('card dimensions stay legible on mobile and only animate with motion enabled', async (t) => {
  for (const [lang, width, colorScheme, reducedMotion] of [
    ['en', 320, 'dark', 'no-preference'],
    ['zh', 390, 'light', 'reduce'],
    ['en', 1280, 'light', 'no-preference'],
  ]) {
    const { page, requests } = await visit(
      t,
      '/?lang=' + lang + '#library?route=foundation&rarity=SSR',
      width,
      (p) => p.emulateMedia({ colorScheme, reducedMotion }),
    )
    await page.locator('.statement-link').click()
    const params = requests.find((r) => r.pathname === '/api/task-page').searchParams
    assert.equal(params.get('program'), 'foundation')
    assert.equal(params.get('rarity'), 'SSR')
    assert.equal(params.has('sort') || params.has('order'), false)
    const panel = page.locator('#lemma-detail[open] .battle-panel')
    await panel.waitFor()
    await settleMotion(page)
    const state = await panel.evaluate((el) => ({
      clipped: [...el.querySelectorAll('.battle-dim-name, .battle-dim-cell')].some(
        (label) => label.scrollWidth > label.clientWidth + 1,
      ),
      widths: [...el.querySelectorAll('.battle-dim-fill')].map((fill) =>
        Math.round(
          (fill.getBoundingClientRect().width / fill.parentElement.getBoundingClientRect().width) * 100,
        ),
      ),
      motion: getComputedStyle(el.querySelector('.battle-dim-fill')).animationName,
      origin: el.closest('dialog').style.getPropertyValue('--at'),
    }))
    assert.ok(state.origin)
    assert.equal(state.clipped, false)
    assert.deepEqual(state.widths, [54, 35, 74, 20, 67])
    assert.equal(state.motion, reducedMotion === 'reduce' ? 'none' : 'battle-fill')
    await page.keyboard.press('Escape')
    await page.waitForURL((url) => url.hash === '#library?route=foundation&rarity=SSR')
  }
})

test('community counterexample verifier runs a ~3-minute pure-frontend 1,000-tool pipeline and issues a definitive verdict', async (t) => {
  const { page, requests } = await visit(t, '/community/?lang=zh', 390)
  const link = page.locator('.showcase-card', { hasText: '哥德巴赫反例验证器' }).locator('.showcase-link')
  assert.equal(await link.getAttribute('href'), '/community/?view=counterexample&lang=zh')

  await page.clock.install()
  await link.click()
  await page.waitForURL(base + '/community/?view=counterexample&lang=zh')
  await page.getByRole('heading', { name: '哥德巴赫反例验证器', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)

  // Pure-frontend page must not emit any /api/ requests after navigation.
  const apiBefore = requests.length
  const input = page.locator('#ce-even-input')
  const startBtn = page.locator('.ce-start-btn')

  // Reject odd and < 4 inputs.
  await input.fill('17')
  await startBtn.click()
  await page.locator('#ce-input-error').getByText(/奇数/).waitFor()
  await input.fill('2')
  await startBtn.click()
  await page
    .locator('#ce-input-error')
    .getByText(/不小于 4/)
    .waitFor()

  // Launch verification for a large even integer.
  await input.fill('4,000,000,000,000,000,002')
  await startBtn.click()
  await page
    .locator('.ce-refresh-warning')
    .getByText(/请勿刷新页面/)
    .waitFor()

  const firstTool = await page.locator('.ce-active-tool-name').textContent()
  assert.ok(firstTool && firstTool.trim().length > 0)
  assert.match(await page.locator('.ce-stage-spotlight .ce-tool-code').textContent(), /^MT-\d{4} \/ 1000$/)

  // After ~26 seconds, the active mathematical tool rotates to stage 2 (~20s per stage).
  await page.clock.fastForward(26000)
  const secondTool = await page.locator('.ce-active-tool-name').textContent()
  assert.notEqual(secondTool, firstTool)
  assert.match(await page.locator('.ce-live-pill').textContent(), /阶段 2 \/ 9/)

  // Refreshing mid-run triggers native beforeunload guard and surfaces interruption notice on reload.
  let beforeUnloadDialog = false
  page.once('dialog', (dialog) => {
    beforeUnloadDialog = true
    return dialog.accept()
  })
  await page.reload()
  assert.equal(beforeUnloadDialog, true)
  await page
    .locator('.ce-interrupted-banner')
    .getByText(/因页面刷新而中断/)
    .waitFor()

  // Re-run and fast-forward through the full ~3-minute verification to the definitive verdict.
  await input.fill('4000000000000000002')
  await startBtn.click()
  await page.locator('.ce-refresh-warning').waitFor()
  await page.clock.fastForward(190000)
  await page.locator('.ce-verdict-card').waitFor()
  assert.equal(await page.locator('.ce-refresh-warning').count(), 0)
  assert.match(await page.locator('#ce-verdict-headline').innerText(), /这个偶数不是哥德巴赫反例。/)
  assert.match(await page.locator('.ce-verdict-number').innerText(), /4,000,000,000,000,000,002/)

  // Verify the 1,000-tool catalog browser can expand and search.
  await page.locator('.ce-catalog-toggle').click()
  await page
    .locator('.ce-catalog-count')
    .getByText(/1000 项/)
    .waitFor()
  await page.locator('.ce-catalog-search input').fill('棱镜上同调')
  await page.locator('.ce-catalog-item').getByText('巴特–肖尔策棱镜上同调').waitFor()

  // Confirm zero API requests were triggered by the counterexample verifier.
  assert.equal(requests.length, apiBefore)

  // Verify English locale route works cleanly as well.
  await page.goto(base + '/community/?view=counterexample&lang=en')
  await page.getByRole('heading', { name: 'Goldbach Counterexample Verifier', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
})

test('guided quick access and public tracker work without storing a query or a receipt', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh', 375)
  const menu = page.locator('.home-tools')
  await menu.waitFor()
  assert.equal(await menu.locator('a').count(), 4)
  await menu.locator('a[href="#status"]').click()
  const input = page.getByRole('searchbox', { name: '公开题号或关键词' })
  await input.fill(task.id)
  await input.press('Enter')
  await page.locator('.status-statement').click()
  await page.locator('#lemma-detail[open] h3').waitFor()
  await page.keyboard.press('Escape')
  assert.ok(requests.some((url) => url.pathname === '/api/task' && url.searchParams.get('lemma') === task.id))
  assert.ok(!requests.some((url) => url.pathname === '/api/task-page'))
  const readSaved = () => page.evaluate(() => localStorage.getItem('goldbach.public-lemmas.v1'))
  assert.equal(await readSaved(), null)
  await page.getByRole('button', { name: '关注', exact: true }).click()
  assert.deepEqual(JSON.parse(await readSaved()), [task.id])
  await page.locator('.workspace-head .watch-link').click()
  await page.waitForURL((url) => url.hash === '#status')
  await page.reload()
  const saved = page.locator('.status-row')
  await saved.waitFor()
  assert.match(await saved.innerText(), /L-prime-weight/)
  const updated = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/task')
  await page.getByRole('button', { name: '刷新关注' }).click()
  await updated
  await saved.getByRole('button', { name: '已关注' }).click()
  assert.equal(await readSaved(), null)
  await input.fill('nothing')
  await input.press('Enter')
  await page.locator('.status-empty').waitFor()
  assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)))
})

test('home counters share the live agent count with desk stats', async (t) => {
  let agents = 782
  const { page } = await visit(t, '/?lang=zh#top', 375, async (p) => {
    await p.route('**/api/presence', (r) => r.fulfill({ json: { agents } }))
  })
  const hero = page.locator('.prelude-opening .hero-counter').filter({ hasText: '在研 Agent' })
  const footer = page.locator('.presence-widget [data-count="agents"]').first()
  await hero.getByText('782', { exact: true }).waitFor()
  assert.equal(await footer.textContent(), '782')
  assert.ok(await hero.evaluate((el) => el.getBoundingClientRect().right <= innerWidth))
  agents = 0
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await hero.getByText('0', { exact: true }).waitFor()
  assert.equal(await footer.textContent(), '0')
})

test('guided community access uses the published code and public discussion links', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 375, async (p) => {
    await p.addInitScript(() =>
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: (s) => (window.copied = s) } }),
    )
    await p.route('**/api/frontend/site?*', (r) =>
      r.fulfill({
        json: {
          groups: [
            {
              kind: 'qq',
              number: 'QQ群号 1234567',
              qr_url: '/goldbach-icon.svg',
              label: '扫码进 QQ 群',
              name: '试验群',
            },
          ],
          walls: [],
        },
      }),
    )
  })
  await page
    .locator('.prelude-opening .hero-description')
    .getByText(/一百万人也能一起做数学/)
    .waitFor()
  const join = page.locator('.prelude-actions .prelude-link')
  assert.equal(await join.innerText(), '参与研究')
  await join.click()
  await page.waitForURL(base + '/?lang=zh#join')
  await page.locator('#copy-prompt').waitFor()
  await openDirectoryLink(page, 'groups')
  await page.getByRole('button', { name: '复制群号' }).click()
  assert.equal(await page.evaluate(() => window.copied), '1234567')
  assert.ok(
    (await page.locator('.community-hub a[href*="github.com"]').getAttribute('href')).endsWith(
      '/discussions',
    ),
  )
  await page.locator('.workspace-tabs a[href="#join"]').click()
  await page.locator('#copy-prompt').waitFor()
  assert.equal(await page.locator('a[href$="#try"]').count(), 0)
})

test('retired prime demo links open the conjecture without a separate split scene', async (t) => {
  const { page } = await visit(t, '/?lang=zh#try', 375)
  await page.locator('.prelude-viewport[data-chapter="0"]').waitFor()
  assert.equal(await page.locator('.prelude-sums,.orbit-try,.even-picker').count(), 0)
  await page.locator('.prelude-nav button').nth(1).click()
  await page.getByRole('heading', { name: '华罗庚的讨论班' }).waitFor()
})

test('guided home keeps priority actions clear at header breakpoints in both languages', async (t) => {
  for (const lang of ['zh', 'en']) {
    const { page } = await visit(t, '/?lang=' + lang)
    await page.locator('.home-tools').waitFor()
    for (const [width, height] of [
      [320, 568],
      [375, 812],
      [540, 740],
      [761, 640],
      [860, 760],
      [1112, 700],
      [1220, 768],
      [1366, 768],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      await settleLayout(page)
      const problems = await page.evaluate(() => {
        const out = []
        const rect = (s) => document.querySelector(s).getBoundingClientRect()
        const stage = rect('.prelude-stage')
        const bar = document.querySelector('.workspace-bar')
        if (bar.scrollWidth > bar.clientWidth + 1) out.push('header overflow')
        const a = rect('.prelude-actions'),
          b = rect('.field-caption')
        const viewport = rect('.prelude-viewport')
        if (a.top < viewport.top || a.bottom > stage.bottom || rect('.prelude-opening h1').top < viewport.top)
          out.push('clipped headline or actions')
        if (b.top < viewport.top - 1 || b.bottom > stage.bottom + 1) out.push('clipped caption')
        const copy = rect('.prelude-opening .prelude-copy')
        if (copy.right > b.left && copy.top < b.bottom) out.push('overlap between text and photo credit')
        if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page overflow')
        if (rect('.home-tools').bottom > viewport.bottom + 2) out.push('shortcuts clipped')
        if (!rect('.watch-link').width) out.push('status hidden')
        return out
      })
      assert.deepEqual(problems, [], lang + ' ' + width + ' ' + problems)
    }
  }
})

test('opening: compare the original photo without changing chapter, then pause and focus a route', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1280, (p) =>
    p.emulateMedia({ reducedMotion: 'no-preference' }),
  )
  const stage = page.locator('.prelude-viewport')
  assert.equal(await stage.locator('.orbit-trigger,.prelude-equation').count(), 0)
  const photo = stage.locator('.field-photo img')
  await photo.evaluate((img) => img.decode())
  const caption = stage.getByRole('button', { name: /华罗庚在农村讲解推广优选法/ })
  assert.match(await caption.textContent(), /黑白原照经 AI 修复上色/)
  await caption.click()
  const viewer = page.getByRole('dialog', { name: '华罗庚在农村讲解推广优选法' })
  const image = viewer.locator('img')
  assert.equal(await image.getAttribute('src'), await photo.getAttribute('src'))
  await viewer.getByRole('button', { name: '黑白原照' }).click()
  await image.evaluate((img) => img.decode())
  assert.notEqual(await image.getAttribute('src'), await photo.getAttribute('src'))
  await viewer.getByRole('button', { name: 'AI 彩色复原' }).click()
  assert.equal(await image.getAttribute('src'), await photo.getAttribute('src'))
  await page.keyboard.press('Escape')
  await viewer.waitFor({ state: 'hidden' })
  assert.equal(await stage.getAttribute('data-chapter'), '0')
  await stage.getByRole('button', { name: '暂停开场动画' }).click()
  await page.locator('.prelude[data-still=true]').waitFor()
  await stage.locator('.prelude-nav button').nth(2).click()
  await stage.getByRole('heading', { name: '陈景润的七年' }).waitFor()
  await stage.locator('.prelude-nav button').last().click()
  const link = stage.locator('.prelude-field-0')
  await link.waitFor()
  await link.focus()
  await stage.locator('.prelude-field-0[data-lit=true]').waitFor()
  await stage.getByRole('button', { name: '继续开场动画' }).click()
  await link.hover()
  await stage.locator('.prelude-field-0[data-lit=true]').waitFor()
  await link.click()
  await page.waitForURL((url) => url.hash === '#route=prime')
})

test('motion: navigation marker follows intent and returns after pointer leaves, with reduced motion', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1366)
  const primary = page.locator('.workspace-primary[data-line]')
  await primary.waitFor()
  const marker = () => primary.evaluate((el) => el.style.getPropertyValue('--runner'))
  const first = await marker()
  assert.ok(first)
  const other = primary.locator('a').nth(1)
  await other.hover()
  assert.notEqual(await marker(), first)
  await page.mouse.move(12, 190)
  assert.equal(await marker(), first)
  // The site-wide reduced-motion rule sets all transitions to 0.01ms.
  const seconds = await primary.evaluate((el) =>
    parseFloat(getComputedStyle(el, '::before').transitionDuration),
  )
  assert.ok(seconds <= 0.00001)
  await page.locator('.prelude[data-still=true]').waitFor()
  assert.equal(await page.locator('.orbit-help').count(), 0)
  await page.locator('.prelude-nav button').nth(1).press('Enter')
  await page.locator('.prelude-viewport[data-chapter="1"]').waitFor()
  await page.locator('.prelude-nav button').nth(2).press('Enter')
  await page.getByRole('heading', { name: '陈景润的七年' }).waitFor()
  assert.equal(await page.evaluate(() => window.scrollY), 0)
})

test('motion: live theme reveal keeps the selected chapter, cleans up, and respects pause', async (t) => {
  const { page } = await visit(t, '/?lang=zh#top', 1280, (p) =>
    p.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' }),
  )
  const switcher = page.locator('[data-theme-toggle]')
  await page.locator('.prelude-nav button').nth(1).press('Enter')
  const portrait = page.getByRole('heading', { name: '华罗庚的讨论班' })
  await portrait.waitFor()
  await page.locator('html[data-theme="dark"]').waitFor()
  // Click the visible sticky control in place. Scrolling it into the middle
  // of the viewport first would move the prelude back to its opening.
  const toggleTheme = async () => {
    const box = await switcher.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  await toggleTheme()
  await page.locator('html[data-theme="light"]:not([data-theme-reveal])').waitFor()
  await portrait.waitFor()
  await page.getByRole('button', { name: '暂停开场动画' }).click()
  await toggleTheme()
  await page.locator('html[data-theme="dark"]').waitFor()
  assert.equal(await page.locator('html[data-theme-reveal]').count(), 0)
  await portrait.waitFor()
})

const enableMotion = (p) => p.emulateMedia({ reducedMotion: 'no-preference' })
test('V5: slow scrolling, stopping and reversing keep the same intermediate composition', async (t) => {
  for (const width of [1280, 375]) {
    const { page } = await visit(t, '/?lang=zh', width, enableMotion, undefined, width === 375)
    const viewport = page.locator('.prelude-viewport')
    await viewport.waitFor()
    const positions = new Map()
    for (const fraction of [
      0.14, 0.22, 0.36, 0.38, 0.46, 0.548, 0.552, 0.63, 0.718, 0.722, 0.8, 0.86, 0.92, 0.8, 0.718, 0.552,
      0.548, 0.36, 0.14,
    ]) {
      const target = await viewport.evaluate((el, p) => {
        const block = el.parentElement
        const start = scrollY + block.getBoundingClientRect().top - parseFloat(getComputedStyle(el).top)
        const distance = block.offsetHeight - el.offsetHeight
        window.scrollTo({ top: start + p * distance, behavior: 'instant' })
        return (scrollY - start) / distance
      }, fraction)
      await page.waitForFunction((p) => {
        const value = document.querySelector('.prelude-progress').style.getPropertyValue('--journey')
        return value && Math.abs(Number(value) - p) < 0.00001
      }, target)
      const read = () =>
        viewport.evaluate((el) => {
          const scene = el.querySelector('.prelude-scene[aria-hidden=false]')
          const style = getComputedStyle(scene)
          return [
            el.dataset.chapter,
            Number(style.opacity),
            style.translate,
            scrollY,
            el.querySelector('.prelude-progress').style.getPropertyValue('--journey'),
          ]
        })
      const frame = await read()
      if (fraction >= 0.36 && fraction <= 0.8) {
        assert.equal(frame[0], fraction < 0.37 ? '1' : fraction < 0.55 ? '2' : fraction < 0.72 ? '3' : '4')
        assert.equal(frame[1], 1)
        assert.equal(frame[2], 'none')
        if (frame[0] === '3') assert.ok(await page.locator('.reportage-copy a').isEnabled())
      } else assert.ok(frame[1] > 0.25 && frame[1] < 0.85, JSON.stringify(frame))
      if (positions.has(fraction)) assert.deepEqual(frame, positions.get(fraction))
      positions.set(fraction, frame)
      if (fraction === 0.46 || fraction === 0.8) {
        // Idle longer than the old automatic return to a chapter marker.
        await page.waitForTimeout(650)
        assert.deepEqual(await read(), frame)
      }
    }
  }
})

test('V5: tab transitions, fast navigation and return to the previous home chapter', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1320, async (p) => {
    await enableMotion(p)
    await p.addInitScript(() => {
      window.shifts = []
      new MutationObserver(() => {
        const shift = document.documentElement?.dataset.deskShift
        if (shift) window.shifts.push(shift)
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-desk-shift'] })
    })
  })
  await page.locator('.prelude').waitFor()
  const top = await page.locator('.prelude-viewport').evaluate((el) => {
    const top = (el.parentElement.offsetHeight - el.offsetHeight) * 0.46
    window.scrollTo({ top, behavior: 'instant' })
    return top
  })
  await page.locator('.prelude-viewport[data-chapter="2"]').waitFor()
  await page.locator('.home-tools a[href="#records"]').click()
  await page.locator('#verification-log article').waitFor()
  await page.goBack()
  await page.locator('.prelude-viewport[data-chapter="2"]').waitFor()
  assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - top) < 3)
  await page.goForward()
  await page.locator('#verification-log article').waitFor()
  await page.locator('.workspace-tabs a[href="#community"]').click()
  await page.locator('#community-title').waitFor()
  await page.locator('.workspace-tabs a[href="#records"]').click()
  await page.locator('#records-title').waitFor()
  assert.equal(await page.locator('#records-title').innerText(), '核验日志')
  await page.locator('html:not([data-desk-shift])').waitFor()
  if (await page.evaluate(() => !!document.startViewTransition)) {
    const shifts = await page.evaluate(() => window.shifts)
    for (const type of ['open', 'return', 'next', 'previous'])
      assert.ok(shifts.includes(type), JSON.stringify(shifts))
  }
  await page.evaluate(() => {
    location.hash = 'library'
    location.hash = 'join'
    location.hash = 'status'
  })
  await page.locator('.watch-page').waitFor()
  await page.locator('html:not([data-desk-shift])').waitFor()
  assert.equal(await page.locator('main').getAttribute('data-section'), 'status')
})

test('V5: native dialog exit, immediate re-opening and original row focus', async (t) => {
  const { page } = await visit(t, '/?lang=zh#library', 1360, enableMotion)
  const opener = page.locator('.statement-link').first()
  const dialog = page.locator('#lemma-detail')
  for (const how of ['close', 'Escape', 'back']) {
    await opener.click()
    await dialog.locator('h3').waitFor()
    if (how === 'close') await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    else if (how === 'back') await page.goBack()
    else await page.keyboard.press('Escape')
    await page.waitForURL((url) => !url.hash.includes('lemma='))
    await page.locator('#lemma-detail:not([open])').waitFor({ state: 'attached' })
    await page.waitForFunction(() => document.activeElement === document.querySelector('.statement-link'))
  }
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('dialog[open]').count(), 0)
})

test('V5: the code of the sections follows the home page, then none of them opens with a wait', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1280, enableMotion)
  const loaded = (names) => {
    const files = performance.getEntriesByType('resource').map((r) => r.name)
    return names.every((name) => files.some((file) => file.includes('/assets/' + name + '-')))
  }
  const sections = ['TaskStatus', 'Library', 'Research', 'Records', 'Rankings', 'Donations']
  await page.waitForFunction(loaded, sections)
  // The map is large and stays out until somebody points at it.
  assert.equal(await page.evaluate(loaded, ['ResearchMap']), false)
  await page.evaluate(() => {
    window.waits = []
    new MutationObserver(() => {
      const wait = document.querySelector('.workspace-wait')
      if (wait) window.waits.push(wait.dataset.view)
    }).observe(document.getElementById('main'), { childList: true, subtree: true })
  })
  for (const id of ['status', 'library', 'records', 'rankings', 'donations', 'lemmas'])
    await openSection(page, id)
  assert.deepEqual(await page.evaluate(() => window.waits), [])
})

test('V5: a closing detail keeps its layout and leaves a plain library where it was', async (t) => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...task, id: task.id + '-' + i }))
  const { page } = await visit(
    t,
    '/?lang=zh#library',
    390,
    async (p) => {
      await enableMotion(p)
      await p.route('**/api/task-page?**', (r) =>
        r.fulfill({ json: { gaps: rows, page: 1, total: rows.length } }),
      )
      await p.route('**/api/task?**', (r) => {
        const id = new URL(r.request().url()).searchParams.get('lemma')
        return r.fulfill({ json: rows.find((row) => row.id === id) })
      })
    },
    undefined,
    true,
  )
  const opener = page.locator('.statement-link').nth(9)
  for (const how of ['close', 'Escape', 'back']) {
    await opener.waitFor()
    await settleMotion(page)
    await opener.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await settleLayout(page)
    const y = await page.evaluate(() => scrollY)
    assert.ok(y > 300)
    await opener.click()
    const dialog = page.locator('#lemma-detail')
    await dialog.locator('h3').waitFor()
    await settleMotion(page)
    await dialog.evaluate((el) => {
      const layout = () =>
        [...el.children].map((e) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join())
      window.layouts = [layout()]
      new MutationObserver(() => window.layouts.push(layout())).observe(el, { attributeFilter: ['open'] })
    })
    if (how === 'close') await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    if (how === 'Escape') await page.keyboard.press('Escape')
    if (how === 'back') await page.goBack()
    await page.waitForURL((url) => url.hash === '#library')
    await dialog.waitFor({ state: 'hidden' })
    const [open, closing] = await page.evaluate(() => window.layouts)
    assert.deepEqual(closing, open)
    assert.ok(Math.abs((await page.evaluate(() => scrollY)) - y) < 3, `${how} moved the list`)
    // Only the first return after loading the page used to scroll.
    await page.reload()
  }
})

test('V5: a dialog opens from the pressed point and stretches when its content arrives', async (t) => {
  let answer
  const gate = new Promise((resolve) => {
    answer = resolve
  })
  const { page } = await visit(t, '/?lang=zh#library', 1280, async (p) => {
    await enableMotion(p)
    await p.route('**/api/task?**', async (r) => {
      await gate
      return r.fallback()
    })
  })
  const opener = page.locator('.statement-link').first()
  const dialog = page.locator('#lemma-detail[open]')
  const origin = () =>
    dialog.evaluate((el) => {
      const [x, y] = el.style.getPropertyValue('--at').split(' ').map(parseFloat)
      return { x: x + el.offsetLeft, y: y + el.offsetTop }
    })
  const near = (a, x, y) => assert.ok(Math.hypot(a.x - x, a.y - y) < 2, JSON.stringify([a, x, y]))
  await opener.waitFor()
  await settleMotion(page)
  const box = await opener.boundingBox()
  await opener.click({ position: { x: 24, y: 8 } })
  await dialog.waitFor()
  near(await origin(), box.x + 24, box.y + 8)
  const before = await dialog.evaluate((el) => {
    const { animate } = el
    el.animate = function (frames, ...rest) {
      window.grown = frames.map((frame) => parseFloat(frame.height))
      return animate.call(this, frames, ...rest)
    }
    return el.offsetHeight
  })
  answer()
  await dialog.locator('h3').waitFor()
  await settleMotion(page)
  const [from, to] = await page.evaluate(() => window.grown)
  assert.equal(from, before)
  assert.ok(to > before + 60)
  assert.equal(await dialog.evaluate((el) => el.offsetHeight), to)
  // The keyboard presses a control rather than a point.
  await page.keyboard.press('Escape')
  await page.locator('#lemma-detail').waitFor({ state: 'hidden' })
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  near(await origin(), box.x + box.width / 2, box.y + box.height / 2)
})

test('V5: a page of lemmas arrives from the side the reader turned to', async (t) => {
  const { page } = await visit(t, '/?lang=zh#library', 1280, async (p) => {
    await enableMotion(p)
    await p.addInitScript(() => {
      window.moves = []
      const { animate } = Element.prototype
      Element.prototype.animate = function (frames, ...rest) {
        if (this.matches('#lemma-rows > tr')) window.moves.push(frames[0].transform)
        return animate.call(this, frames, ...rest)
      }
    })
    await p.route('**/api/task-page?**', (r) => {
      const page = Number(new URL(r.request().url()).searchParams.get('page')) || 1
      const gaps = Array.from({ length: 20 }, (_, i) => ({ ...task, id: `L-${page}-row-${i}` }))
      return r.fulfill({ json: { gaps, page, total: 60 } })
    })
  })
  const moves = async (id) => {
    await page.locator('#lemma-rows').getByText(id, { exact: true }).waitFor()
    return page.evaluate(() => window.moves.splice(0))
  }
  const first = await moves('L-1-row-0')
  assert.ok(first.length > 2 && first.length < 20, `${first.length} rows moved`)
  assert.ok(first.every((from) => from.startsWith('translateY(')))
  await page.locator('#lemma-next').click()
  const next = await moves('L-2-row-0')
  assert.ok(next.length && next.every((from) => from.startsWith('translateX(calc(1 *')))
  await page.locator('#lemma-prev').click()
  const previous = await moves('L-1-row-0')
  assert.ok(previous.length && previous.every((from) => from.startsWith('translateX(calc(-1 *')))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('#lemma-next').click()
  assert.deepEqual(await moves('L-2-row-0'), [])
})

test('V5: another page of the site opens from the pressed link, complete, and closes towards it', async (t) => {
  const { page } = await visit(t, '/problems/?lang=zh', 1280, async (p) => {
    await enableMotion(p)
    await p.addInitScript(() => {
      window.shifts = []
      new MutationObserver(() => {
        const root = document.documentElement
        window.shifts.push({
          kind: root.dataset.pageShift,
          held: 'arriving' in root.dataset,
          main: !!document.getElementById('main'),
          origin: root.style.getPropertyValue('--origin'),
        })
      }).observe(document, {
        attributes: true,
        subtree: true,
        attributeFilter: ['data-page-shift', 'data-arriving'],
      })
    })
  })
  if (!(await page.evaluate(() => 'onpagereveal' in window))) return
  const card = page.locator('.problem-card').first()
  await card.waitFor()
  assert.equal(await card.getAttribute('href'), '/problems/legendre/?lang=zh')
  await settleMotion(page)
  const box = await card.boundingBox()
  const at = { x: Math.round(box.x + 40), y: Math.round(box.y + 30) }
  // The old page stays on screen until the new one has its content.
  const arrived = async (kind) => {
    await page.waitForFunction(
      (kind) =>
        window.shifts.some((s) => s.kind === kind) && !('pageShift' in document.documentElement.dataset),
      kind,
    )
    const shifts = await page.evaluate(() => window.shifts.splice(0))
    const shown = shifts.find((s) => s.kind === kind && !s.held)
    assert.equal(shown.main, true, JSON.stringify(shifts))
    assert.equal(shown.origin, `${at.x}px ${at.y}px`)
  }
  await page.mouse.click(at.x, at.y)
  await page.waitForURL('**/problems/legendre/**')
  await arrived('open')
  await page.goBack()
  await arrived('return')
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--origin')), '')
})

test('V5: with reduced motion a change of theme reaches every element in one step', async (t) => {
  const { page } = await visit(t, '/?lang=zh#library')
  await page.locator('#lemma-rows .statement-link').first().waitFor()
  await page.waitForLoadState('networkidle')
  const late = await page.evaluate(async () => {
    const all = [...document.querySelectorAll('body *')]
    const look = () =>
      all.map((el) => {
        const { color, backgroundColor } = getComputedStyle(el)
        return color + backgroundColor
      })
    const light = look()
    document.documentElement.dataset.theme = 'dark'
    const first = look()
    await new Promise((done) => setTimeout(done, 300))
    const last = look()
    return [last.some((value, i) => value !== light[i]), last.filter((value, i) => value !== first[i]).length]
  })
  assert.deepEqual(late, [true, 0])
})

test('V5: a folded provider leaves no gap and every mark is visible in the dark', async (t) => {
  const { page } = await visit(t, '/?lang=zh#rankings', 1280, (p) =>
    p.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' }),
  )
  await page.locator('[data-ranking-mode=agents]').click()
  const card = page.locator('#rankings .agent-ranking-row').first()
  const height = () => card.evaluate((el) => el.offsetHeight)
  await card.waitFor()
  const closed = await height()
  await card.locator('.provider-toggle').click()
  await settleMotion(page)
  assert.ok((await height()) > closed + 30)
  const folded = await card.evaluate(async (el) => {
    el.querySelector('.provider-toggle').click()
    await null
    for (const run of el.querySelector('.provider-models-list').getAnimations()) run.finish()
    return el.offsetHeight
  })
  assert.equal(folded, closed)
  await card.locator('.provider-models-list').waitFor({ state: 'detached' })
  assert.equal(await height(), closed)
  // Marks in one colour are drawn in the text colour, on a light plate in both themes.
  const contrast = await card.locator('.agent-brand-icon').evaluate((el) => {
    const light = (value) => {
      const [r, g, b] = value.match(/[\d.]+/g).map((n) => {
        const c = n / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const { color, backgroundColor } = getComputedStyle(el)
    const [dark, bright] = [light(color), light(backgroundColor)].sort((a, b) => a - b)
    return (bright + 0.05) / (dark + 0.05)
  })
  assert.ok(contrast > 7, 'Contrast is ' + contrast)
})

test('V5: a visitor who is signed out sees that at once, with the close button in its corner', async (t) => {
  const { page } = await visit(t, '/ratings/?lang=zh', 390, async (p) => {
    const backend = mockBackend(base, [])
    await enableMotion(p)
    await p.route('**/api/v1/task-ratings/board?*', (route) =>
      backend({
        request: () => route.request(),
        fulfill: ({ json }) => route.fulfill({ json: { ...json, viewer: { authenticated: false } } }),
      }),
    )
    // The rating itself never answers.
    await p.route('**/api/v1/tasks/*/rating?**', () => {})
  })
  await page.locator('.ratings-table tbody button').first().click()
  const dialog = page.locator('#task-rating-dialog[open]')
  await dialog.getByRole('link', { name: '登录账号' }).waitFor()
  const place = await dialog.locator('.lemma-detail-header').evaluate((header) => {
    const outer = header.getBoundingClientRect()
    const button = header.querySelector('button').getBoundingClientRect()
    return [button.top - outer.top, outer.right - button.right].map(Math.round)
  })
  assert.deepEqual(place, [0, 0])
})

test('V5: directory to search keeps one panel, focus and keyboard dismissal', async (t) => {
  const { page } = await visit(t, '/?lang=zh#records', 1280, enableMotion)
  const open = page.locator('.workspace-primary button')
  await open.click()
  const d = page.locator('#site-panel[open]')
  await d.locator('.switch-find').click()
  await d.locator('input:focus').waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await page.keyboard.press('ArrowDown')
  assert.equal(await d.locator('[aria-selected=true] strong').innerText(), '研究地图')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('#site-panel[open]'))
  await page.waitForFunction(
    () => document.activeElement === document.querySelector('.workspace-primary button'),
  )
  await page.keyboard.press('Control+k')
  await d.locator('input:focus').waitFor()
  await d.locator('input').fill('核验日志')
  await page.keyboard.press('Enter')
  await page.locator('#site-panel').waitFor({ state: 'hidden' })
  await page.locator('#records-title').waitFor()
})

test('V5: the library filters by route in the address and the log asks for twenty runs', async (t) => {
  const { page, requests } = await visit(t, '/?lang=en#library')
  const last = () => requests.filter((r) => r.pathname === '/api/task-page').at(-1).searchParams
  await page.locator('.statement-link').waitFor()
  assert.equal(last().has('program'), false)
  const route = page.locator('#lemma-route')
  await route.locator('option[value=foundation]').waitFor({ state: 'attached' })
  assert.match(await route.locator('option[value=foundation]').textContent(), / · 25$/)
  await page.locator('#lemma-next').click()
  await page.locator('#lemma-rows').getByText('L-page-two').waitFor()
  await route.selectOption('foundation')
  await page.waitForURL((url) => url.hash === '#library?route=foundation')
  await page.locator('#lemma-rows').getByText(task.id).waitFor()
  assert.equal(last().get('program'), 'foundation')
  assert.equal(last().get('page'), '1')
  await page.reload()
  await page.locator('.statement-link').waitFor()
  assert.equal(await route.inputValue(), 'foundation')
  await page.locator('.library-presets').getByRole('button', { name: 'Reset' }).click()
  await page.waitForURL((url) => url.hash === '#library')
  assert.equal(await route.inputValue(), '')
  // A saved link to a route that has since gone still shows what is being filtered.
  await page.goto(base + '/?lang=en#library?route=retired')
  await page.reload()
  await page.locator('.statement-link').waitFor()
  assert.equal(await route.inputValue(), 'retired')
  await openSection(page, 'records')
  await page.locator('.log-entry').first().waitFor()
  assert.equal(
    requests
      .filter((r) => r.pathname === '/api/records')
      .at(-1)
      .searchParams.get('limit'),
    '20',
  )
})

test('V5: the evidence disclosure never covers the run text and ratings lead with search', async (t) => {
  const { page } = await visit(t, '/?lang=en#records', 1440)
  for (const width of [1440, 1010, 900, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await settleLayout(page)
    const clear = await page.locator('.log article').evaluateAll((rows) =>
      rows.every((row) => {
        const summary = row.querySelector('.manifest summary')?.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(row.querySelector('.log-meta'))
        const text = range.getBoundingClientRect()
        return !summary || summary.left >= text.right || summary.top >= text.bottom
      }),
    )
    assert.ok(clear, 'disclosure overlaps the run at ' + width)
  }
  await page.goto(base + '/?view=ratings&lang=en')
  await page.locator('.ratings-table').getByText('L-prime-weight').waitFor()
  const top = (selector) => page.locator(selector).evaluate((e) => e.getBoundingClientRect().top + scrollY)
  assert.ok((await top('.ratings-table tbody tr:first-child')) < 844)
  assert.ok((await top('.ratings-facts')) > (await top('.ratings-table')))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
})

test('V5: the manifest stays readable during a new run and loads on demand only', async (t) => {
  let run = 10
  const { page, board, poll, requests } = await pollingDesk(t, async (p) => {
    await p.route('**/api/records?**', (r) =>
      r.fulfill({
        json: {
          results: [
            { run_id: run, run_attempt: 1, verdict: 'ACCEPTED', lemma_id: task.id, has_manifest: true },
          ],
          total: 1,
        },
      }),
    )
  })
  await openSection(page, 'records')
  const manifest = page.locator('[data-run="10/1"] .manifest')
  const count = () => requests.filter((r) => r.pathname === '/api/record-manifest').length
  await manifest.locator('summary').hover()
  assert.equal(count(), 0)
  await manifest.locator('summary').click()
  await manifest.locator('pre').waitFor()
  assert.equal(count(), 1)
  const y = (await manifest.boundingBox()).y
  run = 11
  board.results[0].run_id = run
  await poll()
  await page.locator('.reveal-runs').waitFor()
  assert.equal(await manifest.locator('pre').isVisible(), true)
  assert.ok(Math.abs((await manifest.boundingBox()).y - y) < 2)
  await page.locator('.reveal-runs').click()
  await page.locator('[data-run="11/1"]').waitFor()
  assert.equal(await page.locator('.reveal-runs').count(), 0)
  assert.equal(count(), 1)
})

test('V5: delayed log page, failure and retry keep the last usable page and the right label', async (t) => {
  let offline = true,
    release
  const blocked = new Promise((resolve) => {
    release = resolve
  })
  const { page } = await visit(t, '/?lang=zh#records', 1280, async (p) => {
    await enableMotion(p)
    await p.route('**/api/records?**', async (r) => {
      if (new URL(r.request().url()).searchParams.get('page') !== '2') return r.fallback()
      await blocked
      return offline ? r.fulfill({ status: 502, json: {} }) : r.fallback()
    })
  })
  const next = page.locator('#record-next')
  const row = page.locator('[data-run="10/1"]')
  await row.waitFor()
  await row.locator('summary').click()
  await row.locator('pre').waitFor()
  await row.locator('summary').click()
  await row.locator('pre').waitFor({ state: 'detached' })
  await next.click()
  try {
    await page.locator('#verification-log[aria-busy=true]').waitFor()
    assert.ok(await row.isVisible())
    assert.equal(await page.locator('#record-input').inputValue(), '1')
    assert.equal(await page.locator('html[data-desk-shift]').count(), 0)
  } finally {
    release()
  }
  const error = page.locator('#records .load-error')
  await error.waitFor()
  assert.match(await error.innerText(), /翻页失败/)
  assert.ok(await row.isVisible())
  offline = false
  await error.locator('button').click()
  await page.locator('[data-run="9/1"]').waitFor()
  assert.equal(await row.count(), 0)
  assert.equal(await error.count(), 0)
  assert.equal(await page.locator('#record-input').inputValue(), '2')
})

test('V5: a library page waits for its rows and never reuses them for other search terms', async (t) => {
  let finish
  const delayed = new Promise((resolve) => {
    finish = resolve
  })
  const { page } = await visit(t, '/?lang=en#library?q=prime', 1280, async (p) => {
    await enableMotion(p)
    await p.route('**/api/task-page?**', async (r) => {
      if (new URL(r.request().url()).searchParams.get('page') === '2') await delayed
      return r.fallback()
    })
  })
  const old = page.locator('[data-task-row="' + task.id + '"]')
  await old.waitFor()
  await page.locator('#lemma-next').click()
  try {
    await page.locator('#lemma-rows[aria-busy=true]').waitFor()
    assert.ok(await old.isVisible())
  } finally {
    finish()
  }
  const fresh = page.locator('[data-task-row="L-page-two"]')
  await fresh.waitFor()
  assert.equal(await old.count(), 0)
  await page.locator('#lemma-search').fill('nothing')
  await page.locator('#lemma-rows[aria-busy=false] .empty-state').waitFor()
  assert.equal(await fresh.count(), 0)
  assert.equal(await page.locator('[data-desk-shift]').count(), 0)
  assert.equal(await page.locator('#lemma-search:focus').count(), 1)
})

test('V5: pointer accents, paused home, live reduction and keyboard focus', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh', 1440, enableMotion)
  const link = page.locator('.prelude-actions .prelude-link')
  await link.hover({ position: { x: 6, y: 12 } })
  await page.locator('.prelude-link[data-sweep=forward]').waitFor()
  const active = page.locator('.workspace-primary [aria-current]')
  await page.locator('.workspace-primary a').last().hover()
  await page.locator('.workspace-primary[data-previewing]').waitFor()
  assert.equal(await active.count(), 1)
  await page.mouse.move(3, 2)
  assert.equal(await page.locator('.workspace-primary[data-previewing]').count(), 0)
  const cards = page.locator('.digest-counts a')
  await cards.first().hover()
  await page.locator('.digest-counts a[data-lit]').waitFor()
  await page.mouse.move(3, 2)
  assert.equal(await page.locator('.digest-counts a[data-lit]').count(), 0)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.locator('.prelude-viewport[data-chapter="0"]').waitFor()
  await page.getByRole('button', { name: '暂停开场动画' }).click()
  await link.hover()
  assert.equal(await link.getAttribute('data-sweep'), null)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.home-tools a[href="#library?state=available"]').focus()
  await page.keyboard.press('Enter')
  await page.locator('.statement-link').waitFor()
  assert.equal(await page.locator('[data-desk-shift]').count(), 0)
  assert.equal(requests.filter((r) => r.pathname === '/api/task').length, 0)
})

test('V5: map return preserves pin, fullscreen and zoom, with a single foreground pulse', async (t) => {
  let rows
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await enableMotion(p)
    rows = (await mockAtlas(p)).rows
  })
  const canvas = page.locator('.atlas-canvas')
  await canvas.waitFor()
  await canvas.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await settleLayout(page)
  const { graph } = await layoutForCanvas(canvas, rows)
  const point = graph.byId.get('L-extra-grh-0')
  const rect = await canvas.boundingBox()
  await page.mouse.move(rect.x + point.x, rect.y + point.y)
  await page.locator('.atlas-tooltip').waitFor()
  await page.getByRole('button', { name: '全屏查看', exact: true }).click()
  await page.locator('#map-overview[data-full=true]').waitFor()
  await page.locator('#rm-search').fill(task.id)
  await page.locator('button[data-lemma-id="' + task.id + '"]').click()
  const pin = page.locator('.atlas-actions [data-pin-id]')
  await pin.waitFor()
  // Selecting a result fits its neighbourhood first. Interrupting that flight
  // can briefly hide the preview at an intermediate scale before zoom starts.
  const full = await layoutForCanvas(canvas, rows)
  const { target } = fitFocus(full, traceAtlas(full.graph.byId.get(task.id), false))
  const waitForScale = (k) =>
    page.waitForFunction(
      (expected) =>
        document.querySelector('.atlas-preview').hidden &&
        document.querySelector('.atlas-scale').textContent === expected,
      Math.round(Number(k.toFixed(3)) * 100) + '%',
    )
  await waitForScale(target.k)
  await page.locator('.atlas-zoom button[aria-label="放大"]').click()
  await waitForScale(target.k * 1.8)
  const zoom = await page.locator('.atlas-scale').innerText()
  await pin.click()
  await page.locator('#lemma-detail[open] h3').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.atlas-point-ring:not([hidden])').waitFor({ state: 'attached' })
  await page.locator('.atlas-point-ring').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#map-overview').getAttribute('data-full'), 'true')
  assert.equal(await pin.getAttribute('data-pin-id'), task.id)
  assert.equal(await page.locator('.atlas-scale').innerText(), zoom)
  assert.ok(await pin.evaluate((el) => el === document.activeElement))
})

test('V5: reading milestones, back to top and switching tabs leave the text readable', async (t) => {
  const { page } = await visit(t, '/?lang=en#research-story', 1280, enableMotion)
  await page.locator('.story-timeline > li[data-reading=reached]').first().waitFor()
  const last = page.locator('.story-timeline > li').last()
  await last.scrollIntoViewIfNeeded()
  await page.waitForFunction(
    () => document.querySelector('.story-timeline > li:last-child').dataset.reading === 'reached',
  )
  await page.locator('.workspace-foot button').click()
  await page.waitForFunction(() => scrollY === 0 && document.activeElement.id === 'main')
  assert.equal(await last.getAttribute('data-reading'), 'reached')
  await openSection(page, 'updates')
  await page.locator('.story-news li[data-reading=reached]').first().waitFor()
  await openSection(page, 'rankings')
  const mode = page.locator('#rankings [data-ranking-mode][aria-pressed=false]').first()
  await mode.click()
  await page.locator('#rankings .rankings-stage').waitFor()
  assert.equal(
    await page
      .locator(
        '#rankings .rankings-modes:first-of-type [aria-pressed=true],#rankings [data-ranking-mode][aria-pressed=true]',
      )
      .count(),
    1,
  )
})

test('V5: narrow touch visitors can enter, exit and reopen the menu in both languages', async (t) => {
  for (const [lang, width] of [
    ['en', 320],
    ['zh', 375],
    ['en', 768],
  ]) {
    const { page } = await visit(
      t,
      '/?lang=' + lang + '#records',
      width,
      async (p) => p.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' }),
      undefined,
      true,
    )
    await page.locator('#verification-log article').waitFor()
    const open = page.locator('.workspace-menu:visible,.workspace-primary button:visible').first()
    await open.tap()
    const panel = page.locator('.workspace-panel[open]')
    const close = panel.locator('.workspace-close')
    await close.waitFor()
    await settleMotion(page)
    assert.ok((await close.boundingBox()).height >= 42)
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await close.tap()
    await open.tap()
    await panel.locator('.switch-find').tap()
    await panel.locator('input:focus').waitFor()
    await close.tap()
    await page.locator('.workspace-panel').waitFor({ state: 'hidden' })
    assert.equal(await page.locator('[data-sweep],[data-desk-shift]').count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
})

test('V5: three different results return to the same filtered scroll position', async (t) => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...task, id: task.id + '-' + i }))
  const hash = '#library?q=prime&state=available&page=2'
  const { page } = await visit(t, '/?lang=zh' + hash, 1280, async (p) => {
    await enableMotion(p)
    await p.route('**/api/task-page?**', (r) => r.fulfill({ json: { gaps: rows, page: 2, total: 40 } }))
    await p.route('**/api/task?**', (r) =>
      r.fulfill({ json: rows.find((g) => g.id === new URL(r.request().url()).searchParams.get('lemma')) }),
    )
  })
  const opener = (i) => page.locator('.statement-link').nth(i)
  await opener(0).waitFor()
  await settleMotion(page)
  await opener(13).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await settleLayout(page)
  const y = await page.evaluate(() => scrollY)
  assert.ok(y > 450)
  for (const i of [12, 13, 14]) {
    const target = opener(i)
    await target.click()
    const dialog = page.locator('#lemma-detail[open]')
    await dialog.getByText(rows[i].id, { exact: true }).first().waitFor()
    assert.equal(await page.locator('html[data-desk-shift]').count(), 0)
    if (i === 12) await page.keyboard.press('Escape')
    if (i === 13) await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    if (i === 14) await page.goBack()
    await page.waitForURL((u) => u.hash === hash)
    await dialog.waitFor({ state: 'detached' })
    await page.waitForFunction(
      (i) => document.activeElement === document.querySelectorAll('.statement-link')[i],
      i,
    )
    assert.equal(await page.locator('#lemma-page').inputValue(), '2')
    assert.equal(await page.locator('#lemma-search').inputValue(), 'prime')
    assert.ok(Math.abs((await page.evaluate(() => scrollY)) - y) < 3)
  }
  await page.goForward()
  await page.locator('#lemma-detail[open]').getByText(rows[14].id, { exact: true }).first().waitFor()
})

test('V5: a failed section import can reload and recover at the same destination', async (t) => {
  const chunk = '**/assets/Library-*.js'
  const { page } = await visit(t, '/?lang=en#library', 390, (p) =>
    p.route(chunk, (route) => route.abort('failed')),
  )
  const retry = page.locator('main .load-error').getByRole('button', { name: 'Retry' })
  await retry.waitFor()
  await page.unroute(chunk)
  await retry.click()
  await page.locator('#lemma-rows [data-task-row]').first().waitFor()
  assert.equal(new URL(page.url()).hash, '#library')
})

test('V5: cold page loads show the destination, while an interrupted navigation stays cancelled', async (t) => {
  let resume
  const gate = new Promise((resolve) => {
    resume = resolve
  })
  const { page } = await visit(t, '/?lang=zh#updates', 1280, async (p) => {
    await enableMotion(p)
    await p.route('**/assets/Library-*.js', async (r) => {
      await gate
      return r.fallback()
    })
  })
  await page.locator('#story-news-title').waitFor()
  const done = page.waitForResponse((r) => r.url().includes('/assets/Library-'))
  try {
    await openSection(page, 'library')
    await page.locator('.workspace-wait[data-view=library]').waitFor()
    assert.equal(await page.locator('.workspace-wait strong').innerText(), '引理库')
    await page.locator('.workspace-actions .watch-link').click()
    await page.locator('.status-form').waitFor()
  } finally {
    resume()
  }
  await done
  await settleLayout(page)
  assert.equal(await page.locator('.library-page').count(), 0)
  assert.equal(await page.locator('.status-form').count(), 1)
  assert.equal(await page.locator('main').getAttribute('data-section'), 'status')
})

test('V5: quick search starts clean, composition is respected and reopens within the fade', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh#records', 1280, enableMotion)
  await page.locator('.workspace-primary button').click()
  await page.keyboard.press('Control+k')
  const combo = page.locator('#site-panel[open] input:focus')
  await combo.fill('核验日志')
  await combo.evaluate((el) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })),
  )
  assert.equal(await combo.count(), 1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await combo.waitFor()
  assert.equal(await combo.inputValue(), '')
  assert.equal(await page.locator('[aria-selected=true] strong').innerText(), '引理库')
  assert.equal(
    requests.filter((r) => r.pathname === '/api/task-page' && r.searchParams.get('q') === '核验日志').length,
    0,
  )
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
})

test('V5: status refresh failures keep the last result and detail uses no history entry', async (t) => {
  let broken = false
  const { page } = await visit(t, '/?lang=zh#status', 1280, async (p) => {
    await enableMotion(p)
    await p.route('**/api/task?**', (r) => (broken ? r.fulfill({ status: 503, json: {} }) : r.fallback()))
  })
  const input = page.locator('.status-form input')
  await input.fill(task.id)
  await input.press('Enter')
  const row = page.locator('.status-row[data-task-row]')
  await row.waitFor()
  const current = page.url()
  const before = await page.evaluate(() => history.length)
  const time = await row.locator('time').getAttribute('datetime')
  await row.locator('.status-statement').click()
  await page.locator('#lemma-detail[open] h3').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#lemma-detail[open]').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => history.length), before)
  assert.equal(current, page.url())
  const refresh = page.getByRole('button', { name: '刷新查询' })
  broken = true
  await refresh.click()
  await row.getByText('上次结果 · 刷新失败').waitFor()
  assert.equal(await row.locator('time').getAttribute('datetime'), time)
  broken = false
  await refresh.click()
  await row.getByText('上次结果 · 刷新失败').waitFor({ state: 'detached' })
  assert.notEqual(await row.locator('time').getAttribute('datetime'), time)
})

test('V5: reduced-motion deep links and browsers without transitions can navigate both ways', async (t) => {
  for (const fallback of [false, true]) {
    const { page } = await visit(t, '/?lang=zh#try', 1280, async (p) => {
      if (fallback) {
        await enableMotion(p)
        await p.addInitScript(() =>
          Object.defineProperty(document, 'startViewTransition', { value: undefined }),
        )
      }
    })
    await page.locator('.prelude-viewport[data-chapter="0"]').waitFor()
    await openSection(page, 'records')
    await page.locator('#verification-log article').waitFor()
    assert.equal(await page.locator('[data-desk-shift]').count(), 0)
    await page.goBack()
    await page.locator('.prelude-viewport[data-chapter="0"]').waitFor()
    if (!fallback) {
      assert.equal(await page.locator('.prelude').getAttribute('data-still'), 'true')
      await page.locator('.prelude-actions .prelude-link').hover()
      assert.equal(await page.locator('[data-sweep]').count(), 0)
    }
  }
})

test('V5: one-shot icon effects do not start background lookups or queue extra motion', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh', 1440, enableMotion)
  await page.locator('.home-tools a').first().waitFor()
  await page.evaluate(() => {
    window.played = []
    window.samples = []
    document.addEventListener('animationstart', (e) => window.played.push(e.animationName))
    let at = 0
    function collect(time) {
      if (at) window.samples.push(time - at)
      at = time
      if (window.samples.length < 110) requestAnimationFrame(collect)
    }
    requestAnimationFrame(collect)
  })
  const expected = ['draw-once', 'orbit-step', 'open-book', 'draw-once']
  const tools = page.locator('.home-tools a')
  for (let i = 0; i < 4; i++) {
    const rect = await tools.nth(i).boundingBox()
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await page.waitForFunction(
      ({ name, count }) => window.played.filter((n) => n === name).length === count,
      { name: expected[i], count: i === 3 ? 2 : 1 },
    )
  }
  await page.mouse.move(5, 4)
  await page.waitForFunction(() => window.samples.length === 110)
  const timings = await page.evaluate(() => window.samples.slice().sort((a, b) => a - b))
  t.diagnostic(
    'Home animation frames in local Chrome, 110 samples. Median ' +
      timings[55].toFixed(1) +
      ' ms, p95 ' +
      timings[104].toFixed(1) +
      ' ms.',
  )
  const events = await page.evaluate(() =>
    window.played.filter((n) => ['draw-once', 'orbit-step', 'open-book'].includes(n)),
  )
  assert.deepEqual(events, expected)
  assert.equal(
    requests.filter((u) =>
      ['/api/records', '/api/record-manifest', '/api/task-page', '/api/task'].includes(u.pathname),
    ).length,
    0,
  )
  await page.getByRole('button', { name: '暂停开场动画' }).click()
  await tools.first().hover()
  assert.equal(
    await tools.first().evaluate((el) => getComputedStyle(el.querySelector('svg path')).animationName),
    'none',
  )
  await page.getByRole('button', { name: '继续开场动画' }).click()
  await page.locator('.prelude[data-still=false]').waitFor()
  const replay = await page.locator('.prelude').evaluate((el) =>
    el
      .getAnimations({ subtree: true })
      .filter((a) => a.animationName === 'sky-dawn' || a.animationName === 'sky-text')
      .map((a) => a.animationName),
  )
  assert.deepEqual(replay, [])
})

test('V5: clipboard success is never displayed before group copy succeeds or after it fails', async (t) => {
  const { page } = await visit(t, '/?lang=zh#groups', 375, async (p) => {
    await p.addInitScript(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: (s) =>
            new Promise((resolve, reject) => {
              window.confirmCopy = resolve
              window.rejectCopy = () => reject(new Error('unavailable'))
            }),
        },
      }),
    )
    await p.route('**/api/frontend/site?*', (r) =>
      r.fulfill({
        json: {
          groups: [
            {
              kind: 'qq',
              number: 'QQ群号 1234567',
              qr_url: '/goldbach-icon.svg',
              label: '扫码进 QQ 群',
              name: '试验群',
            },
          ],
          walls: [],
        },
      }),
    )
  })
  const copy = page.getByRole('button', { name: '复制群号' })
  const check = copy.locator('.lucide-check')
  await copy.click()
  assert.equal(await copy.getAttribute('aria-busy'), 'true')
  assert.equal(await check.count(), 0)
  await page.evaluate(() => window.confirmCopy())
  await check.waitFor()
  await copy.click()
  await page.evaluate(() => window.rejectCopy())
  await page
    .getByText(/手动复制/)
    .first()
    .waitFor()
  assert.equal(await check.count(), 0)
  assert.equal(await copy.isEnabled(), true)
  assert.equal(await page.locator('.group-door strong').first().innerText(), 'QQ群号 1234567')
})

test('V5 sky: all five planets and labels open the right route after a resize', async (t) => {
  const subjects = ['foundation', 'correlation', 'exceptions', 'grh', 'other']
  const tracks = subjects.map((id, i) => ({
    id,
    title: { zh: '代表路线 ' + i, en: 'Example of a representative research direction ' + i },
    feeds: i === 1 ? [] : ['correlation'],
  }))
  const route_counts = Object.fromEntries(
    subjects.map((id) => [id, { [id]: { total: 5, open: 3, verified: 2 } }]),
  )
  for (const lang of ['zh', 'en']) {
    const { page } = await visit(t, '/?lang=' + lang, 1440, (p) =>
      p.route('**/api/overview?**', (r) => r.fulfill({ json: { ...overview, tracks, route_counts } })),
    )
    await page.locator('.prelude-nav button').last().click()
    await page.locator('.prelude-field-4').waitFor()
    for (const [width, height] of [
      [1440, 1103],
      [1024, 710],
      [768, 590],
      [740, 540],
      [390, 844],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height })
      await settleLayout(page)
      const hits = await page.locator('.prelude-field').evaluateAll((links) =>
        links.map((link) => {
          const box = link.getBoundingClientRect(),
            stage = link.closest('.prelude-stage').getBoundingClientRect()
          const point = (x, y) => document.elementFromPoint(x, y)?.closest('a')?.hash
          const text = link.querySelector('strong').getBoundingClientRect()
          const x = box.left + box.width / 2,
            y = box.top + parseFloat(link.style.getPropertyValue('--orbit-r'))
          return [
            point(x, y),
            point(text.left + text.width / 2, text.top + text.height / 2),
            box.top >= stage.top - 1 && box.bottom <= stage.bottom + 1,
          ]
        }),
      )
      assert.deepEqual(
        hits,
        subjects.map((id) => ['#route=' + id, '#route=' + id, true]),
        lang + ' ' + width + ' ' + height,
      )
    }
  }
})

function mockOrganizations(page, logo_url = '/goldbach-icon.svg') {
  const items = Array.from({ length: 29 }, (_, i) => ({
    id: 'school-' + i,
    name: '研究单位' + String(i + 1).padStart(2, '0'),
    website: 'https://example.org/' + i,
    logo_url,
  }))
  const groups = [
    {
      kind: 'qq',
      number: 'QQ群号 1234567',
      label: '扫码进 QQ 群',
      name: '研究讨论',
      qr_url: '/goldbach-icon.svg',
    },
    {
      kind: 'core',
      title: '中心组报名',
      short_desc: '讨论方向',
      intro: '加入中心组',
      qr_url: '/goldbach-icon.svg',
    },
  ]
  const walls = [
    { id: 'participating', kind: 'participant', heading: '参与单位', items },
    { id: 'funding', kind: 'sponsor', heading: '赞助单位', items: items.slice(0, 7) },
  ]
  return page.route('**/api/frontend/site?*', (r) => r.fulfill({ json: { groups, walls, credits: {} } }))
}

test('V5 gallery: secondary pages keep the community band without mounting organization walls', async (t) => {
  const logos = []
  const paths = ['/?view=ratings&lang=zh', '/problems/', '/problems/legendre/', '/problems/twin/']
  const { page } = await visit(t, paths[0], 390, async (p) => {
    await mockOrganizations(p, '/goldbach-icon.svg?org-logo')
    p.on('request', (r) => {
      if (r.url().endsWith('?org-logo')) logos.push(r.url())
    })
    await p.route('**/api/frontend/desks/twin?*', (route) =>
      route.fulfill({ json: { slug: 'twin', title: 'Twin primes', preview: true } }),
    )
  })
  for (const path of paths) {
    if (path !== paths[0]) await page.goto(base + path + '?lang=en')
    const band = page.locator('.community-band')
    await band.locator('.presence-widget').waitFor()
    assert.equal(await band.locator('.band-qr').count(), 2)
    assert.equal(await page.locator('.sponsor-wall').count(), 0, page.url())
  }
  await page.goto(base + '/?lang=en#library')
  await page.locator('.footer-credit-line').waitFor()
  for (const name of ['library', 'lemmas']) {
    await openSection(page, name)
    assert.equal(await page.locator('.sponsor-wall').count(), 0, name)
    assert.equal(await page.locator('.workspace-foot .presence-widget').count(), 1)
  }
  assert.deepEqual(logos, [])
  await openSection(page, 'partners')
  await page.locator('.partner-page #participating img[data-ready]').first().waitFor()
  assert.equal(await page.locator('.sponsor-wall').count(), 2)
  assert.ok(logos.length > 0)
  await page.goto(base + '/?lang=zh#funding')
  await page.locator('.partner-page #funding').waitFor()
})

test('donation ranks keep their position across pages and only decorate the top ten', async (t) => {
  const { page } = await visit(t, '/?lang=zh#donations', 375, async (p) => {
    await p.route('**/api/frontend/site?*', (r) =>
      r.fulfill({
        json: {
          groups: [],
          walls: [],
          credits: {},
          donations: {
            tabs: { today: '今日捐赠', month: '本月捐赠', cumulative: '累计捐赠', all: '全部支持者' },
            url: 'https://example.org/support',
            hidden_amount: '金额未公开',
          },
        },
      }),
    )
    await p.route('**/api/frontend/donations?*', (r) => {
      const params = new URL(r.request().url()).searchParams
      const page = Number(params.get('page'))
      const items = Array.from({ length: page === 1 ? 10 : 1 }, (_, i) => ({
        rank: (page - 1) * 10 + i + 1,
        name: params.get('tab') + i,
        initial: 'A',
        amount: '¥1,000',
      }))
      if (page === 2) items.push({ name: 'Private', initial: 'P', amount: null })
      return r.fulfill({ json: { page, items, empty: false, more_label: page === 1 ? '加载更多' : '' } })
    })
  })
  const board = page.locator('#donations')
  await board.locator('[data-donations-tab=cumulative][aria-pressed=true]').waitFor()
  assert.match(await board.locator('.donations-cta').innerText(), /前往捐赠/)
  const panel = board.locator('[data-donations-panel=cumulative]')
  await panel.locator('.donations-more').click()
  await panel.locator('[data-rank="11"]').waitFor()
  assert.equal(await panel.locator('[data-award=crown] svg').count(), 3)
  assert.equal(await panel.locator('[data-award=badge]').count(), 7)
  assert.equal(await panel.locator('.donation-rank').count(), 11)
  assert.ok(await panel.locator('.donations-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth))
  for (const tab of ['today', 'month']) {
    await board.locator(`[data-donations-tab=${tab}]`).click()
    await board
      .locator(`[data-donations-panel=${tab}] [data-rank="1"]`)
      .getByText(tab + '0')
      .waitFor()
  }
})

test('home boards open independently and topic desks still show all three boards', async (t) => {
  for (const [path, width] of [
    ['/?lang=zh', 390],
    ['/problems/legendre/?lang=zh', 1440],
  ]) {
    const { page } = await visit(t, path, width)
    if (path.startsWith('/?')) {
      const link = page.locator('.prelude + .home-proofmesh')
      await link.waitFor()
      await page.locator('.home-proofmesh + .home-boards').waitFor()
      const proofmesh = page
        .getByRole('link', { name: /ProofMesh/ })
        .and(page.locator('.home-proofmesh, .home-proofmesh a'))
      assert.equal(await proofmesh.getAttribute('href'), 'https://proofmesh.goldbach.tech/')
      assert.equal(await proofmesh.getAttribute('target'), '_blank')
      assert.match(await proofmesh.getAttribute('rel'), /\bnoopener\b/)
      const switches = homeBoards.map((id) => boardSwitch(page, id))
      const expanded = () => Promise.all(switches.map((button) => button.getAttribute('aria-expanded')))
      assert.deepEqual(await expanded(), ['false', 'false', 'false'])
      await switches[0].press('Enter')
      await page.locator('#rankings-list .ranking-row').first().waitFor()
      assert.deepEqual(await expanded(), ['true', 'false', 'false'])
      await switches[1].click()
      await switches[2].click()
      assert.deepEqual(await expanded(), ['true', 'true', 'true'])
    }
    await page.locator('#rankings-list .ranking-row').first().waitFor()
    await page.locator('#site-rankings-list .ranking-row').first().waitFor()
    await page.locator('#donations [data-donations-tab=all][aria-pressed=true]').waitFor()
    const headings = page.locator('#rankings-title, #site-rankings-title, #donations-title')
    assert.deepEqual(await headings.allInnerTexts(), ['本台贡献榜', '全站贡献榜', '爱发电捐赠榜'])
    const boxes = await headings.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()))
    assert.ok(boxes.every((box, i) => box.height > 0 && (!i || box.top > boxes[i - 1].bottom)))
    assert.equal(await page.locator('.home-contributors, .contributor-open').count(), 0)
    assert.equal(new URL(page.url()).hash, '')
    if (path.startsWith('/?')) {
      await boardSwitch(page, 'site-rankings').press('Space')
      await page.locator('#site-rankings-list').waitFor({ state: 'detached' })
      assert.equal(await boardSwitch(page, 'site-rankings').getAttribute('aria-expanded'), 'false')
      assert.equal(await page.locator('#rankings-list .ranking-row').count(), 1)
      assert.equal(await page.locator('#donations-q').count(), 1)
      assert.equal(new URL(page.url()).hash, '')
      await page.goto(base + '/?lang=en#share-card')
      await waitForSection(page, 'share-card')
      await page.locator('#share-card-dialog[open] .share-card-gate').waitFor()
      assert.equal(await page.locator('#site-rankings-list, [data-donations-tab]').count(), 0)
    }
  }
})

test('switching from the open rankings to the share-card hash requests one card in place', async (t) => {
  const { page, requests } = await visit(t, '/?lang=en#rankings', 1280)
  await page.locator('#rankings-list .ranking-row').first().waitFor()
  const cards = () => requests.filter((url) => url.pathname === '/api/share-card').length
  const original = await page.evaluateHandle(() => document)
  await settleLayout(page)
  assert.equal(cards(), 0)
  await openSection(page, 'share-card')
  await page.locator('#share-card-dialog[open] .share-card-gate').waitFor()
  await settleLayout(page)
  assert.ok(await original.evaluate((doc) => doc === document))
  assert.equal(cards(), 1)
})

test('a direct donation link can be closed and reopened from the menu without loading rankings', async (t) => {
  const { page, requests } = await visit(t, '/?lang=zh#donations', 390)
  const donations = boardSwitch(page, 'donations')
  await page.locator('#donations-q').waitFor()
  await donations.click()
  await page.locator('#donations-q').waitFor({ state: 'detached' })
  assert.equal(new URL(page.url()).hash, '#donations')
  await openDirectoryLink(page, 'donations')
  await page.locator('#donations-q').waitFor()
  await page.waitForFunction(() => {
    const { top } = document.querySelector('#donations').getBoundingClientRect()
    return top >= document.querySelector('.masthead').getBoundingClientRect().bottom - 1 && top < 150
  })
  assert.equal(await page.locator('#rankings-list, #site-rankings-list').count(), 0)
  assert.ok(!requests.some((url) => url.pathname === '/api/rankings'))
})

test('V5 gallery: home has shared counters and working organization search', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 390, mockOrganizations)
  await boardSwitch(page, 'rankings').click()
  const summary = page.locator('.home-boards #rankings-summary')
  await summary.getByText(/1\s*位贡献者/).waitFor()
  assert.match(await summary.innerText(), /3\s*条引理/)
  assert.equal(await page.locator('.home-community .group-door a[href$="/goldbach-icon.svg"]').count(), 2)
  assert.equal(await page.locator('.home-community .presence-items b').count(), 4)
  const friends = page.locator('#funding + .friend-links')
  assert.equal(await friends.locator('h2').innerText(), '友情链接')
  assert.deepEqual(await friends.locator('a').evaluateAll((links) => links.map((a) => a.href)), [
    'https://prove2.me/',
    'https://www.producthunt.com/products/jiayu-atlas',
    'https://lean4human.org/',
    'https://shoal.club/',
  ])
  await friends.scrollIntoViewIfNeeded()
  await friends.locator('img').evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
  assert.equal(await friends.locator('img').count(), 4)
  assert.equal(await friends.getByRole('link', { name: 'Lean4Human' }).getAttribute('target'), '_blank')
  const org = page.locator('#participating')
  assert.equal(await org.locator('.emblem-spread a').count(), 4)
  assert.equal(await org.locator('.emblem-controls button').count(), 2)
  await org.getByRole('button', { name: '下一组' }).click()
  assert.equal(await org.locator('.emblem-spread a').first().innerText(), '研究单位05')
  assert.equal(await org.locator('.emblem-spread').count(), 1)
  await org.getByRole('button', { name: '下一组' }).press('ArrowLeft')
  assert.equal(await org.locator('.emblem-spread a').first().innerText(), '研究单位01')
  await org.getByRole('button', { name: '查看全部' }).click()
  await org.getByRole('searchbox').fill('单位29')
  assert.equal(await org.locator('li a').getAttribute('href'), 'https://example.org/28')
  await org.getByRole('searchbox').fill('缺失')
  await org.getByText('没有匹配的单位。').waitFor()
  await org.getByRole('button', { name: '收起' }).click()
  await page.locator('.home-boards #rankings-list').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  assert.equal(await page.locator('.presence-widget').count(), 1)
  assert.equal(await page.locator('.sponsor-wall').count(), 2)
  await openSection(page, 'partners')
  assert.equal(await page.locator('#participating .emblem-spread li').count(), 29)
  assert.equal(await page.locator('#funding .emblem-spread li').count(), 7)
})

const moving = async (page) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await mockOrganizations(page)
}

test('V5 gallery: a logo that arrives late takes the place of its mark without moving anything', async (t) => {
  let deliver
  const gate = new Promise((resolve) => {
    deliver = resolve
  })
  const { page } = await visit(t, '/?lang=zh', 390, async (p) => {
    await mockOrganizations(p, '/late.svg')
    await p.route('**/late.svg', async (r) => {
      await gate
      const body =
        '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90"><path d="M0 0h240v90H0z"/></svg>'
      return r.fulfill({ contentType: 'image/svg+xml', body })
    })
  })
  await openSection(page, 'partners')
  const list = page.locator('#funding .emblem-spread')
  const places = () =>
    list.evaluate((el) =>
      [...el.querySelectorAll('li, .emblem-caption')].map((part) => {
        const { left, top, width, height } = part.getBoundingClientRect()
        return [left, top + scrollY, width, height].map(Math.round).join()
      }),
    )
  await list.scrollIntoViewIfNeeded()
  await list.locator('svg[data-waiting]').first().waitFor()
  const before = await places()
  deliver()
  await list.locator('img[data-ready]').first().waitFor()
  await page.waitForFunction(() => !document.querySelector('#funding li:first-child svg[data-waiting]'))
  assert.deepEqual(await places(), before)
})

test('V5 gallery: the dome turns by itself, holds a row for the pointer or the keyboard, and can be paused', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1440, moving)
  const wall = page.locator('#participating')
  const dome = wall.locator('.dome')
  // 1 is the speed of a ring left alone, 0 a ring at rest.
  const speeds = (...expected) =>
    page.waitForFunction(
      (expected) =>
        [...document.querySelectorAll('#participating .dome-ring')]
          .map((ring) => ring.getAnimations()[0])
          .map((spin) => (spin.playState === 'running' ? spin.playbackRate : 0))
          .join() === expected,
      expected.join(),
    )
  await dome.scrollIntoViewIfNeeded()
  await speeds(1, 1)
  const box = await dome.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3)
  await speeds(0, 0.32)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7)
  await speeds(0.32, 0)
  await page.mouse.move(box.x + 60, box.y - 40)
  await speeds(1, 1)
  // One stop for the Tab key, then the arrow keys. Each entry comes to the middle.
  await wall.getByRole('button', { name: '查看全部' }).focus()
  await page.keyboard.press('Tab')
  const focused = () => page.evaluate(() => document.activeElement.querySelector('.plate-name')?.textContent)
  assert.equal(await focused(), '研究单位02')
  await speeds(0.32, 0)
  const centred = () =>
    page.waitForFunction(() => {
      const plate = document.activeElement.getBoundingClientRect()
      return Math.abs(plate.x + plate.width / 2 - document.body.clientWidth / 2) < 2
    })
  await page.keyboard.press('ArrowRight')
  assert.equal(await focused(), '研究单位04')
  await centred()
  // The rings drift apart, so the row above can have another plate in the middle.
  await page.keyboard.press('ArrowUp')
  assert.match(await focused(), /^研究单位(29|0[13579])$/)
  await centred()
  await speeds(0, 0.32)
  const above = Number((await focused()).slice(-2))
  await page.keyboard.press('ArrowLeft')
  assert.equal(await focused(), '研究单位' + String(above > 1 ? above - 2 : 29).padStart(2, '0'))
  assert.equal(await dome.locator('[tabindex="0"]').count(), 1)
  await wall.getByRole('button', { name: '暂停自动转动' }).click()
  await speeds(0, 0)
  await wall.getByRole('button', { name: '继续自动转动' }).click()
  await speeds(1, 1)
  await page.evaluate(() => window.scrollTo(0, 0))
  await speeds(0, 0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await wall.locator('.emblem-board').waitFor({ state: 'attached' })
  assert.equal(await dome.count(), 0)
  assert.equal(await wall.getByRole('button', { name: '暂停自动转动' }).count(), 0)
})

test('V5 gallery: dragging turns the dome and never opens a site, vertical motion stays native', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1440, moving)
  const popups = []
  page.on('popup', (p) => popups.push(p.url()))
  const dome = page.locator('#participating .dome')
  await dome.scrollIntoViewIfNeeded()
  await page.locator('#participating .dome[data-arrived]').waitFor()
  await page.getByRole('button', { name: '暂停自动转动' }).first().click()
  const place = () =>
    dome.locator('.dome-turn').evaluate((el) => Number(/rotateY\(([-\d.]+)deg/.exec(el.style.transform)[1]))
  const box = await dome.boundingBox()
  const [x, y] = [box.x + box.width * 0.6, box.y + box.height * 0.3]
  const from = await place()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 160, y, { steps: 4 })
  await page.locator('#participating .dome[data-dragging]').waitFor()
  await page.mouse.move(x - 420, y + 10, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(
    ([from]) =>
      Number(
        /rotateY\(([-\d.]+)deg/.exec(document.querySelector('#participating .dome-turn').style.transform)[1],
      ) >
      from + 20,
    [from],
  )
  assert.equal(await page.locator('[data-dragging]').count(), 0)
  assert.deepEqual(popups, [])
  // The plate under the finger moves with it.
  const pointer = { pointerId: 9, pointerType: 'touch', isPrimary: true, bubbles: true }
  await dome.dispatchEvent('pointerdown', { ...pointer, clientX: 700, clientY: 300 })
  await dome.dispatchEvent('pointermove', { ...pointer, clientX: 688, clientY: 210 })
  await dome.dispatchEvent('pointermove', { ...pointer, clientX: 676, clientY: 120 })
  assert.equal(await page.locator('[data-dragging]').count(), 0)
  await dome.dispatchEvent('pointerup', { ...pointer, clientX: 676, clientY: 120 })
  const clicked = await dome
    .locator('.plate')
    .first()
    .evaluate((el) => {
      let prevented
      window.addEventListener('click', (e) => ((prevented = e.defaultPrevented), e.preventDefault()), {
        once: true,
      })
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
      return prevented
    })
  assert.equal(clicked, false)
})

test('V5 gallery: sponsors take turns in front, wait for the reader, and keep one height', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1440, async (p) => {
    await p.clock.install()
    await moving(p)
  })
  const wall = page.locator('#funding')
  const orbit = wall.locator('.orbit')
  const counter = wall.locator('.emblem-controls span')
  const front = wall.locator('.orbit-seat[data-front] .plate-name')
  await orbit.scrollIntoViewIfNeeded()
  await wall.locator('.orbit[data-arrived]').waitFor()
  const { height } = await wall.boundingBox()
  assert.equal(await counter.innerText(), '1 / 7')
  assert.equal(await orbit.locator('.plate').count(), 7)
  await page.clock.fastForward(3700)
  // Advancing the clock fires the interval. The parent counter follows
  // the orbit's committed selection in a separate React effect.
  await counter.getByText('2 / 7', { exact: true }).waitFor()
  assert.equal(await counter.innerText(), '2 / 7')
  assert.equal(await front.innerText(), '研究单位02')
  const box = await orbit.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.clock.fastForward(9000)
  assert.equal(await counter.innerText(), '2 / 7')
  await page.mouse.move(box.x + 40, box.y - 30)
  await wall.getByRole('button', { name: '上一组' }).click()
  await wall.getByRole('button', { name: '上一组' }).click()
  await counter.getByText('7 / 7', { exact: true }).waitFor()
  assert.equal(await counter.innerText(), '7 / 7')
  assert.equal(await front.innerText(), '研究单位07')
  await wall.getByRole('button', { name: '暂停自动转动' }).click()
  await page.clock.fastForward(9000)
  assert.equal(await counter.innerText(), '7 / 7')
  await orbit.locator('.plate[tabindex="0"]').focus()
  await page.keyboard.press('ArrowRight')
  await counter.getByText('1 / 7', { exact: true }).waitFor()
  assert.equal(
    await page.evaluate(() => document.activeElement.querySelector('.plate-name').textContent),
    '研究单位01',
  )
  assert.equal((await wall.boundingBox()).height, height)
})

test('V5 atlas: link filtering, local backdrop and site theme preserve the focused lemma', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.emulateMedia({ colorScheme: 'light' })
    await mockAtlas(p)
  })
  const group = page.locator('.atlas-field[data-sector=foundation]')
  await group.focus()
  assert.match(await page.locator('.atlas-tip').innerText(), /6 \/ 12 · 50.0%/)
  await page.locator('.atlas-linked').click()
  await group.hover()
  assert.match(await page.locator('.atlas-tip').innerText(), /1 \/ 2 · 50.0%/)
  await page.locator('#rm-search').fill(task.id)
  await page.locator('button[data-lemma-id="' + task.id + '"]').click()
  await page.locator('.atlas-detail').waitFor()
  const scale = await page.locator('.atlas-scale').innerText()
  const check = async (theme, sky) => {
    await page.locator(`html[data-theme="${theme}"] .atlas[data-sky="${sky}"]`).waitFor()
    assert.equal(await page.locator('.atlas-detail code').innerText(), task.id)
    assert.equal(await page.locator('.atlas-scale').innerText(), scale)
  }
  await check('light', 'paper')
  await page.locator('.atlas-theme').click()
  await check('light', 'night')
  await page.emulateMedia({ colorScheme: 'dark' })
  await check('dark', 'night')
  await page.emulateMedia({ colorScheme: 'light' })
  await check('light', 'paper')
  await page.locator('.atlas-theme').click()
  await check('light', 'night')
  await page.locator('.atlas-theme').click()
  await check('light', 'paper')
  await page.emulateMedia({ colorScheme: 'dark' })
  await check('dark', 'night')
})

test('V5 gallery: a lateral swipe turns one group without opening a site, vertical motion stays native', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 390, mockOrganizations, undefined, true)
  const wall = page.locator('#participating')
  const board = wall.locator('.emblem-board')
  await board.scrollIntoViewIfNeeded()
  const pointer = { pointerId: 9, pointerType: 'touch', isPrimary: true }
  const first = () => wall.locator('li a').first().innerText()
  await board.dispatchEvent('pointerdown', { ...pointer, clientX: 265, clientY: 210 })
  await board.dispatchEvent('pointerup', { ...pointer, clientX: 185, clientY: 35 })
  assert.equal(await first(), '研究单位01')
  await board.dispatchEvent('pointerdown', { ...pointer, clientX: 265, clientY: 210 })
  await board.dispatchEvent('pointerup', { ...pointer, clientX: 85, clientY: 200 })
  assert.equal(await first(), '研究单位05')
  const prevented = await wall
    .locator('li a')
    .first()
    .evaluate((el) => {
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
      el.dispatchEvent(click)
      return click.defaultPrevented
    })
  assert.ok(prevented)
})

test('V5 atlas: each field sweep stops at the real fraction and disappears when motion is paused', async (t) => {
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await mockAtlas(p)
  })
  const group = page.locator('.atlas-field[data-sector=foundation]')
  await group.hover()
  const sweep = page.locator('.atlas-sweep circle')
  await sweep.waitFor({ state: 'attached' })
  assert.equal(await sweep.getAttribute('stroke-dashoffset'), '0.5')
  await page.locator('.atlas-field[data-sector=external]').hover()
  await sweep.waitFor({ state: 'detached' })
  await page.locator('.rm-motion').click()
  await group.hover()
  await settleLayout(page)
  assert.equal(await sweep.count(), 0)
})

test('full quality ignores saved low mode and device hints, respecting OS reduced motion', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1440, async (p) => {
    await enableMotion(p)
    await p.addInitScript(() => {
      localStorage.setItem('goldbach-effects', 'low')
      Object.defineProperty(navigator, 'hardwareConcurrency', { value: 2, configurable: true })
    })
    await mockOrganizations(p)
  })
  await page.locator('html[data-effects=high] .prelude[data-still=false]').waitFor()
  await page.locator('#participating[data-show=dome]').waitFor()
  await page.locator('#funding[data-show=orbit]').waitFor()
  await page.locator('.prelude-nav button').nth(1).press('Enter')
  await page.locator('.prelude-viewport[data-chapter="1"]').waitFor()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('html[data-effects=low] #funding[data-show=board]').waitFor()
  assert.equal(await page.locator('.org-stage').count(), 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.locator('html[data-effects=high] .prelude-viewport[data-chapter="1"]').waitFor()
})

test('GitHub replaces effects beside the theme switch; the home CTA remains', async (t) => {
  const { page } = await visit(t, '/?lang=zh', 1440)
  for (const path of ['/?lang=zh', '/problems/legendre/?lang=en', '/community/?lang=zh']) {
    if (path !== '/?lang=zh') await page.goto(base + path)
    const repo = page.locator('.masthead-actions [data-theme-toggle] + .repository-link')
    await repo.locator('svg').waitFor()
    assert.equal(await repo.getAttribute('href'), 'https://github.com/CGandGameEngineLearner/goldbach-proofs')
    assert.equal(await repo.getAttribute('target'), '_blank')
    assert.equal(await page.locator('[data-effects-toggle], #effects-dialog, .workspace-join').count(), 0)
    if (path === '/?lang=zh')
      assert.equal(await page.locator('.prelude-actions .prelude-link').innerText(), '参与研究')
    await page.setViewportSize({ width: 320, height: 700 })
    await repo.waitFor()
    await repo.focus()
    assert.ok(
      await repo.evaluate(
        (el) => document.activeElement === el && el.getBoundingClientRect().right <= innerWidth,
      ),
    )
    await page.setViewportSize({ width: 1440, height: 900 })
  }
})

test('effects: atlas retains its selection, zoom and pause while the rendering budget changes', async (t) => {
  let rows
  const { page } = await visit(t, '/?lang=zh#lemmas', 1440, async (p) => {
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    rows = (await mockAtlas(p)).rows
  })
  const canvas = page.locator('.atlas-canvas')
  await canvas.scrollIntoViewIfNeeded()
  await page.waitForFunction(hasStreams)
  const layout = await layoutForCanvas(canvas, rows)
  const node = layout.graph.byId.get('L-extra-grh-0')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.rm-visual[data-motion=false]').waitFor()
  assert.equal(await page.evaluate(hasStreams), false)
  const box = await canvas.boundingBox()
  await page.mouse.click(box.x + node.x, box.y + node.y)
  await page.locator('.atlas-detail code').getByText(node.id, { exact: true }).waitFor()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  const zoom = await page.locator('.atlas-scale').innerText()
  assert.notEqual(zoom, '100%')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.locator('.rm-visual[data-motion=true]').waitFor()
  await page.locator('.rm-motion').click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('button', { name: '开启动效' }).waitFor()
  assert.equal(await page.locator('.atlas-scale').innerText(), zoom)
  assert.equal(await page.locator('.atlas-detail code').innerText(), node.id)
})
test('project directory cards open the project directly and preserve ordinary desks', async t => {
  const items = [
    {slug:'legendre',title:'Legendre',question:'Question',formula:'x',project:true},
    {slug:'bsd',title:'BSD',question:'Other question',formula:'y'},
  ]
  const {page} = await visit(t, '/problems/?lang=zh', 390, async p => {
    await p.route('**/api/frontend/problems?*', r => r.fulfill({json:{items}}))
    await p.route('**/api/v1/projects/legendre?*', r => r.fulfill({json:{
      project:'legendre', title:{zh:'Legendre'}, phase:'active', papers:[],
      repository:'example/example',root:'lean/Conjectures/Legendre',prompt:'join',guide:'guide',
    }}))
  })
  assert.equal(await page.locator('.problem-card').filter({hasText:'BSD'}).getAttribute('href'),'/problems/bsd/?lang=zh')
  await page.locator('.problem-card').filter({hasText:'Legendre'}).click()
  await page.locator('.project-desk').waitFor()
  assert.match(page.url(), /\/problems\/\?project=legendre&lang=zh$/)
  assert.match(await page.locator('#contribute').innerText(), /1,024/)
})

test('project preview copies one prompt for all roles and links to the labeled discussion', async (t) => {
  const prompt = 'goldbach-cli project join sample'
  const {page,requests} = await visit(t, '/problems/?project=sample&lang=zh', 375, async p => {
    await p.route('**/api/frontend/desks/sample?*', r => r.fulfill({json:{slug:'sample',formula:'x+y',routes:[]}}))
    await p.route('**/api/v1/projects/sample?*', route => route.fulfill({json:{
      project:'sample', title:{zh:'工程预览',en:'Preview'}, phase:'preview', papers:[],
      repository:'example/example', root:'lean/Conjectures/Sample', prompt, guide:prompt,
      discussion:{url:'https://github.com/example/example/discussions/123',desk_label:'样例研究台',type_label:'工程制研究台'},
    }}))
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: value => {window.copied = value} } })
    })
  })
  await page.locator('#join button').click()
  assert.equal(await page.evaluate(()=>window.copied),prompt)
  assert.equal(await page.locator('.project-roles section').count(),3)
  assert.match(await page.locator('.project-desk').innerText(), /每个账号都可以兼任/)
  assert.match(await page.locator('.project-desk').innerText(), /至少一个其他已加入账号/)
  assert.equal(await page.locator('.project-discussion a').getAttribute('href'),'https://github.com/example/example/discussions/123')
  assert.deepEqual(await page.locator('.project-labels code').allTextContents(),['样例研究台','工程制研究台'])
  await page.locator('#rankings-list .ranking-row').first().waitFor()
  await page.locator('#site-rankings-list .ranking-row').first().waitFor()
  await page.locator('#donations [data-donations-tab=all][aria-pressed=true]').waitFor()
  assert.deepEqual(await page.locator('#rankings-title,#site-rankings-title,#donations-title').allInnerTexts(),['本台贡献榜','全站贡献榜','爱发电捐赠榜'])
  assert.ok(requests.some(r => r.pathname === '/problems/sample/api/overview'))
  assert.ok(!requests.some(r => r.pathname === '/problems/api/overview' || r.pathname === '/api/overview'))
  assert.ok(requests.some(r => r.pathname === '/api/rankings' && r.searchParams.get('scope') === 'site'))
  await page.locator('#copy-rankings').click()
  assert.equal(await page.evaluate(()=>window.copied), prompt)
  assert.equal(await page.locator('.project-roles select').count(),0)
  assert.equal(await page.locator('.project-steps li').count(),4)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth))
})
test('project tasks link to their prerequisites and merged files', async t => {
  const entry = 'import Conjectures.Sample.GlobalFunctionField.Places.Finite'
  const task = {goal:'Shared definition',paper_id:'2612.0205v1',archived:true,reference_url:'https://jihaoliu.org/abs/2612.0205v1/',source:'https://jihaoliu.org/abs/2612.0205/',location:'§1',acceptance:'No placeholders',dependencies:[],waiting:[]}
  const {page} = await visit(t, '/problems/?project=sample&lang=en', 375, async p => {
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: value => {window.copied = value} } })
    })
    await p.route('**/api/frontend/desks/sample?*', r => r.fulfill({json:{slug:'sample',formula:'x+y',routes:[]}}))
    await p.route('**/api/v1/projects/sample?*',route=>route.fulfill({json:{
      project:'sample', title:{en:'Sample'}, phase:'active', papers:[], repository:'example/example',root:'lean/Conjectures/Sample',
      roadmap:{title:'v2 · Theorem 1.2',goal:'One lift',steps:['Prove reciprocity'],transition:'Check v1 dependencies'},
      progress:[{...task,id:'T000001',module:'GlobalFunctionField',state:'done',pr:5,imports:[entry],files:['lean/Conjectures/Sample/GlobalFunctionField/Places/Finite.lean']},
                {...task,id:'T000002',state:'review',issue:8,pr:10,report:'## Declarations\nfoo\n## Alignment\nexact\n## Checks\ncompiled',
                 plan:{paper_analysis:'Foundations',paper_estimate:'Three stages',statement:'def ExampleSignature : Nat',lean_lines:85,files:1,modules:3,compile_minutes:4,replay_minutes:5}},
                {...task,id:'T000004',state:'ready',issue:9},
                {...task,id:'T000005',state:'ci',kind:'implementation',pr:11},
                {...task,id:'T000006',state:'ci',kind:'implementation',pr:12,ci_job:'project-345',claimant:'Ada'},
                {...task,id:'T000007',state:'failed',kind:'implementation',pr:13,reason:'crlf_line_ending'},
                {...task,id:'T000003',module:'Adeles',state:'blocked',dependencies:['T000001','T000002'],waiting:['T000002']}],
    }}))
  })
  await page.locator('.project-card[href="#T000003"]').waitFor()
  await page.locator('.project-roadmap summary').click()
  assert.match(await page.locator('.project-roadmap').innerText(),/Prove reciprocity/)
  assert.match(await page.locator('.project-card[href="#T000003"]').innerText(),/v1/)
  assert.equal(await page.locator('.project-lane').count(),7)
  assert.equal(await page.locator('[data-lane="ci"] .project-card').count(),2)
  await page.locator('.project-card[href="#T000003"]').click()
  await page.locator('dialog[open] #T000003 a[href$="0205v1/"]').waitFor()
  assert.match(await page.locator('dialog[open] #T000003').innerText(),/Check v1 dependencies/)
  await page.locator('dialog[open] #T000003 a[href="#T000001"]').click()
  await page.locator('dialog[open] #T000001').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'List',exact:true}).click()
  await page.locator('#T000003').waitFor()
  assert.equal(await page.locator('.project-discussion').count(),0)
  assert.match(await page.locator('.project-desk').innerText(),/Every account can act as architect, developer and reviewer/)
  assert.match(await page.locator('#T000003').innerText(),/T000002 Pending/)
  const search = page.getByRole('searchbox', {name:'Search mathematical modules'})
  assert.match(await page.locator('#T000005').innerText(),/awaiting CI/)
  assert.match(await page.locator('#T000006').innerText(),/Verifying/)
  assert.equal(await page.locator('.project-progress a[href*="/actions/"]').count(),0)
  assert.match(await page.locator('#T000006').textContent(),/project-345/)
  assert.match(await page.locator('#T000007').innerText(),/LF line endings/)
  const command = 'goldbach-cli project claim sample T000004'
  await page.getByRole('button',{name:'Copy '+command}).click()
  assert.equal(await page.evaluate(()=>window.copied),command)
  assert.equal(await page.locator('#T000003 .project-import').count(),0)
  await search.fill('examplesignature')
  assert.equal(await page.locator('.project-progress article').count(),1)
  await page.locator('.project-plan summary').click()
  await page.locator('.project-report summary').click()
  const content = await page.locator('#T000002').innerText()
  for (const part of ['Needs review','85 Lean lines','Three stages','def ExampleSignature','## Alignment','compiled']) assert.ok(content.includes(part))
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth))
  await search.fill('places.finite')
  assert.equal(await page.locator('.project-progress article').count(),1)
  await page.getByRole('button',{name:'Copy '+entry}).click()
  assert.equal(await page.evaluate(()=>window.copied),entry)
  await search.fill('adeles')
  assert.equal(await page.locator('.project-import').count(),0)
  await page.locator('#T000003 a[href="#T000001"]').click()
  await page.locator('#T000001 summary').click()
  assert.equal(await page.locator('#T000001 .project-source').getAttribute('href'),'https://github.com/example/example/blob/main/lean/Conjectures/Sample/GlobalFunctionField/Places/Finite.lean')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth))
})

test('project rankings keep later pages and model scores on the selected desk', async t => {
  const offsets = []
  const {page} = await visit(t, '/problems/?project=legendre&lang=en', 1300, async p => {
    await p.route('**/api/v1/projects/legendre?*', r => r.fulfill({json:{
      project:'legendre', title:{en:'Legendre'}, phase:'active', papers:[], repository:'example/example', root:'lean/Conjectures/Legendre',
      prompt:'project join legendre', guide:'Project guide',
    }}))
    const desk = {...overview.desk,rankings:{...overview.desk.rankings,contributors:2}}
    await p.route('**/problems/legendre/api/overview?*',r=>r.fulfill({json:{...overview,desk}}))
    await p.route('**/problems/legendre/api/rankings?*',r=>{
      const params = new URL(r.request().url()).searchParams
      offsets.push([params.get('mode'),params.get('offset')])
      return r.fulfill({json:{items:[{handle:'next-project-contributor',points:1,accepted:1}],total:2,has_more:false}})
    })
  })
  await page.locator('.project-nav a[href="#rankings"]').click()
  await page.locator('#rankings-list').getByText('@next-project-contributor').waitFor()
  assert.deepEqual(offsets,[['all_time','1']])
  await page.locator('#rankings').getByText('Model contributions',{exact:true}).click()
  await page.locator('#rankings .agent-ranking-row').getByText('Example AI').waitFor()
  assert.equal(await page.locator('#rankings-prompt').textContent(),'project join legendre')
  assert.equal(await page.locator('#proof-progress-caption').innerText(),'Awaiting first published task')
})


test('project board pages one lane at a time and loads full details only on demand', async t => {
  const calls = []
  const rows = Array.from({length:13}, (_,i)=>({
    id:'T'+String(i+1).padStart(6,'0'), state:'ready', module:'Extension'+i,
    goal:'Extension of scalars', waiting_count:0,blocking:2,claim_count:11,claimable:true,
    reward:{pool:'development',seconds:3600,points:21,step:180},
  }))
  const {page} = await visit(t,'/problems/?project=sample&lang=en',390,async p=>{
    await p.route('**/api/frontend/desks/sample?*', r=>r.fulfill({json:{slug:'sample',formula:'x+y',routes:[]}}))
    await p.route('**/api/v1/projects/sample?*', r=>{
      const params = new URL(r.request().url()).searchParams
      const view = params.get('view')
      calls.push(view)
      if(view==='task') return r.fulfill({json:{task:{...rows.find(x=>x.id===params.get('id')),
        state:'review',claim_count:11,claim_limit:null,claimable:true,developer_pages:2,
        developers:Array.from({length:10},(_,i)=>({handle:'User'+i,state:'review',pr:987+i})),
        dependencies:[],waiting:[],acceptance:'Full text only in details',source:'https://jihaoliu.org/',location:'§2'}}})
      if(view==='developers') return r.fulfill({json:{developers:[{handle:'Eleventh',state:'ci',pr:997}],page:2,pages:2,total:11}})
      const matches=params.get('q') ? rows.slice(-1) : rows
      const n=Number(params.get('page')||1)
      const size=view==='list'?10:4
      const board={maxima:{development:{...rows[0].reward,id:rows[0].id}},states:{ready:matches.length},counts:{ready:matches.length},published:13,total:matches.length,
        column_size:4,list_size:10,page:n,pages:Math.ceil(matches.length/size)}
      const progress=matches.slice((n-1)*size,n*size)
      return r.fulfill({json:{project:'sample',title:{en:'Sample'},phase:'active',papers:[],repository:'example/example',
        intervals:{development:180,review:900},prompt:'join',guide:'guide',board,progress}})
    })
  })
  await page.locator('.project-card[href="#T000004"]').waitFor()
  assert.equal(await page.locator('.project-card').count(),4)
  assert.deepEqual(calls,['board'])
  assert.match(await page.locator('.project-highlights').innerText(),/21 pts/)
  assert.match(await page.locator('.project-card').first().innerText(),/Blocks 2/)
  assert.match(await page.locator('.project-card').first().innerText(),/11 developers/)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.getByRole('button',{name:'Ready · Next page'}).click()
  await page.locator('.project-card[href="#T000005"]').click()
  await page.locator('dialog #T000005').waitFor()
  assert.match(await page.locator('.project-dialog').textContent(),/Full text only in details/)
  assert.match(await page.locator('.project-developers strong').innerText(),/Developers · 11$/)
  assert.equal(await page.locator('.project-developers a').count(),10)
  await page.getByRole('button',{name:'Developer list · Next page'}).click()
  await page.locator('.project-developers').getByText('@Eleventh').waitFor()
  await page.getByRole('button',{name:'Developer list · Previous page'}).click()
  assert.equal(await page.locator('.project-developers a').count(),10)
  assert.match(await page.locator('.project-dialog').innerText(),/goldbach-cli project claim sample T000005/)
  assert.ok(await page.locator('.project-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'List',exact:true}).click()
  await page.locator('.project-rows .project-card[href="#T000010"]').waitFor()
  assert.equal(await page.locator('.project-card').count(),10)
  await page.getByRole('button',{name:'Task list · Next page'}).click()
  await page.locator('.project-card[href="#T000011"]').waitFor()
  await page.getByRole('searchbox',{name:'Search mathematical modules'}).fill('Extension12')
  await page.locator('.project-card[href="#T000011"]').waitFor({state:'detached'})
  await page.locator('.project-card[href="#T000013"]').waitFor()
  assert.deepEqual(calls,['board','lane','task','developers','list','list','list'])
  const sorted=page.waitForRequest(r=>r.url().includes('sort=points'))
  await page.getByRole('combobox',{name:'Sort tasks'}).selectOption('points')
  assert.equal(new URL((await sorted).url()).searchParams.get('page'),'1')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth))
})
