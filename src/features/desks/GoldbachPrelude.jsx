import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Activity,
  ArrowUpRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Pause,
  Play,
  Mouse,
  Orbit,
  LibraryBig,
  ClipboardCheck,
} from 'lucide-react'
import { lang, locale, tr } from '../../js/config.mjs'
import { liveAgents, subscribeAgents } from '../../js/liveAgents.mjs'
import { GoldbachIntro, DiscussionLink } from '../../content/Introduction'
import { CreditsLine, OriginNote } from '../../components/WebContent'
import { researchMap } from '../../js/overview.mjs'
import { mainPrograms } from './profile'
import { enterAction, leaveAction } from './accents'
import { restoringPosition } from './location'
import { FieldPhoto } from './FieldPhoto'
import { useMovingLine } from './useMovingLine'
import { effectsLevel, subscribeEffects } from '../../js/effects.mjs'
import { pacer, sharpness } from '../../js/frames.mjs'
import { createSky } from './prelude-sky.mjs'
import leo from './leo-de-moura.jpg'
import hua from './Hua_Luogeng_1956-color.webp'
import chen from './Chen_Jingrun-color.webp'
import chenReading from './chen-reading-color.webp'
import { chapters, captionAt, followScroll, readingOffset, routePreview, scrollProgress } from './prelude.mjs'
import '../../css/prelude-scroll.css'

const steps = tr(
  ['猜想', '华罗庚的讨论班', '陈景润的七年', '徐迟笔下的陈景润', 'AI 与 Lean', '研究路线'],
  ['Conjecture', 'Hua’s seminar', 'Chen’s seven years', 'Xu Chi on Chen', 'AI and Lean', 'Research routes'],
)
const shortSteps = tr(
  ['猜想', '华罗庚', '陈景润', '徐迟', 'Lean', '路线'],
  ['Idea', 'Hua', 'Chen', 'Xu', 'Lean', 'Map'],
)
const routeChapter = chapters.length - 1
const reportage = 'https://www.163.com/dy/article/F1HBHO1I0511C3KH.html'
const restorationNote = tr(
  '黑白原照经 AI 技术修复并上色',
  'Black-and-white original restored and colorized using AI',
)

function Reportage() {
  return (
    <article className="reportage">
      <figure className="reportage-portrait">
        <img
          data-photo={chenReading}
          width="1431"
          height="1099"
          alt={tr('陈景润在书架前翻阅书籍', 'Chen Jingrun reading at a desk in front of bookshelves')}
          decoding="async"
          fetchPriority="low"
        />
        <figcaption>
          <a
            href="https://bjb.cas.cn/tbzt2016/dnzt/sd/jdwz/202007/t20200730_5648092.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            {tr('陈景润读书照 · 图源：中国科学院', 'Chen Jingrun reading · Chinese Academy of Sciences')}
          </a>
          <small className="restoration-note">{restorationNote}</small>
        </figcaption>
      </figure>
      <div className="reportage-copy">
        <div className="history-date">1978 · {tr('徐迟笔下的陈景润', 'Xu Chi on Chen Jingrun')}</div>
        <blockquote cite={reportage} lang="zh">
          <p>他独独爱上了数学。</p>
          <p>他跋涉在数学的崎岖山路，吃力地迈动步伐。</p>
          <p className="reportage-peak">
            他只知攀登，在千仞深渊之上；
            <br />
            他只管攀登，在无限风光之间。
          </p>
          <p>一张又一张的运算稿纸，像漫天大雪似的飞舞，铺满了大地。</p>
        </blockquote>
        <cite>
          {tr('徐迟 · 报告文学《哥德巴赫猜想》节选', 'Excerpts from Xu Chi’s Goldbach’s Conjecture')}
        </cite>
        <small>
          {tr('原载《人民文学》1978 年第 1 期', 'First published in People’s Literature, January 1978')}
        </small>
        <a href={reportage} target="_blank" rel="noopener noreferrer">
          {tr('阅读原文', 'Read in Chinese')} <ArrowUpRight size={17} aria-hidden />
        </a>
        <small>{tr('网易转载版', 'Reprinted on NetEase')}</small>
      </div>
    </article>
  )
}

const archive = [
  {
    photo: hua,
    width: 1152,
    height: 1366,
    credit: tr('华罗庚，1956 年 · 牛畏予摄', 'Hua Luogeng, 1956 · Niu Weiyu'),
    file: 'Hua_Luogeng_1956.jpg',
    years: '1953 — 1956',
    title: tr('华罗庚的讨论班', 'Hua’s seminar'),
    opening: tr(
      '1953 年，北京。华罗庚在中国科学院数学研究所开了一个讨论班。他选了两百多年悬而未决的哥德巴赫猜想，带年轻人学解析数论。',
      'Beijing, 1953. Hua Luogeng chose Goldbach’s conjecture to teach analytic number theory at the Chinese Academy of Sciences.',
    ),
    ending: tr(
      '王元就在其中。三年后，他用筛法证明了「3＋4」：每个充分大的偶数都能拆成两项，按重数计算，一项最多有三个素因子，另一项最多有四个。',
      'In 1956, his student Wang Yuan proved “3 + 4”: every sufficiently large even number is a sum of two terms with at most three and four prime factors respectively.',
    ),
    source: 'https://amss.cas.cn/ryszl/wy/mtsm/202106/P020210625308902194718.pdf',
    label: tr('读王元的故事', 'Read about Wang Yuan (Chinese)'),
  },
  {
    photo: chen,
    width: 1080,
    height: 1457,
    credit: tr('青年陈景润，1960 年 · 摄影者不详', 'Chen Jingrun, 1960 · Photographer unknown'),
    file: 'Chen_Jingrun.jpg',
    years: '1966 — 1973',
    title: tr('陈景润的七年', 'Chen’s seven years'),
    opening: tr(
      '1966 年，陈景润宣布证明了「1＋2」。七年后，《中国科学》刊出了他的完整证明。',
      'In 1966, Chen Jingrun announced his “1 + 2” result. Seven years later, Scientia Sinica published the full proof.',
    ),
    ending: tr(
      '每个充分大的偶数，减去某个素数后，剩下的要么是素数，要么是两个素数的乘积。能否保证余下的也是素数？「1＋1」至今未解。',
      'Every sufficiently large even number is a prime plus either a prime or a product of two primes. Can we always choose a prime for the second term? That is the unsolved “1 + 1”.',
    ),
    source: 'https://doi.org/10.1360/za1973-3-2-111',
    label: tr('读 1973 年论文', 'Read the 1973 paper'),
  },
]

function HistoryFrame({ entry }) {
  return (
    <article className="history-frame">
      <figure>
        <img
          data-photo={entry.photo}
          width={entry.width}
          height={entry.height}
          alt={entry.credit}
          decoding="async"
          fetchPriority="low"
        />
        <figcaption>
          <a href={'https://commons.wikimedia.org/wiki/File:' + entry.file} target="_blank" rel="noopener">
            {entry.credit}
          </a>
          <small className="restoration-note">{restorationNote}</small>
        </figcaption>
      </figure>
      <div className="history-script">
        <div className="history-date">{entry.years}</div>
        <h2>{entry.title}</h2>
        <p>{entry.opening}</p>
        <p>{entry.ending}</p>
        <a href={entry.source} target="_blank" rel="noopener">
          {entry.label} <ArrowUpRight size={15} aria-hidden />
        </a>
      </div>
    </article>
  )
}
const number = (value) => value?.toLocaleString(locale) ?? '—'

function VerificationStory({ counts }) {
  return (
    <article className="verification-story">
      <figure>
        <img
          data-photo={leo}
          alt="Leonardo de Moura"
          width="600"
          height="600"
          decoding="async"
          fetchPriority="low"
        />
        <figcaption>
          <strong>Leonardo de Moura</strong>
          {tr('2013 年创建 Lean', 'Created Lean in 2013')}
          <a href="https://lean-lang.org/fro/team/#leo-de-moura" target="_blank" rel="noopener noreferrer">
            {tr('图源', 'Photo')} · Lean FRO ↗
          </a>
        </figcaption>
      </figure>
      <div className="verification-copy">
        <div className="history-date">
          {tr('AI 与 Lean 形式化验证', 'AI and formal verification in Lean')}
        </div>
        <h2>{tr('AI 写的证明，怎么知道对不对？', 'How do we check an AI proof?')}</h2>
        <p>
          <strong>{tr('分工证明。', 'Collaborate. ')}</strong>
          {tr(
            '大家把难题拆成小命题，叫作「引理」。你和 AI 证明一条，别人就能接着用。',
            'We split problems into lemmas. You and your AI can prove one so others can build on it.',
          )}
        </p>
        <p>
          <strong>{tr('Lean 核验推理。', 'Check the logic. ')}</strong>
          {tr(
            '论文和课本可以用「同理可得」「不难得到」「读者可自证」略去推导。在 Lean 中，证明要从公理和题设出发，严格遵守逻辑规则。工具可以自动补全推导，但每一步都必须通过内核检查。',
            'Papers can leave steps to the reader. Lean proofs start from axioms and assumptions. Tools can fill in steps, but the kernel checks every inference against the rules of logic.',
          )}
        </p>
        <p>
          <strong>{tr('社区对照原题。', 'Check the question. ')}</strong>
          {tr(
            '有没有多加条件、漏掉情况？重大成果发布前，我们会在数千人的社区公告。任何人都能用 ',
            'Did we add assumptions or miss a case? Before major releases, we invite the community to review. Use ',
          )}
          <code>git clone</code>
          {tr(' 下载源码，独立复核，把复现报告发到 ', ' to get the code, rerun the checks and report in ')}
          <a
            href="https://github.com/CGandGameEngineLearner/goldbach-proofs/discussions"
            target="_blank"
            rel="noopener noreferrer"
          >
            {tr('GitHub 讨论区', 'GitHub Discussions')}
          </a>
          {tr('。', '.')}
        </p>
        <div className="verification-result">
          <p>
            {counts && (
              <>
                {tr('当前研究路线已核验 ', 'This roadmap has ')}
                <b>{number(counts.accepted)}</b>
                {tr(' 条引理。', ' verified lemmas. ')}
              </>
            )}
            {tr('强哥德巴赫猜想仍未解决。', 'The strong Goldbach conjecture remains open.')}
          </p>
          <p>
            {tr(
              '社区已发布预印本《AI 时代大规模协作数学》。',
              'Our preprint explores large-scale collaboration in mathematics with AI.',
            )}
          </p>
          <div className="verification-links">
            <a href={'/?view=papers&lang=' + lang}>{tr('科研成果', 'Research results')} →</a>
            <a href="#records">{tr('核验日志', 'Verification log')} →</a>
            <a
              href="https://github.com/OurGoldbachProofs/char2-twin-primes-goldbach/discussions/2"
              target="_blank"
              rel="noopener noreferrer"
            >
              {tr('复现报告示例', 'Sample report')} ↗
            </a>
          </div>
        </div>
      </div>
    </article>
  )
}

function MapLink({ children }) {
  return (
    <a className="prelude-link" onPointerEnter={enterAction} onPointerLeave={leaveAction} href="#lemmas">
      {children}
      <ArrowUpRight size={17} aria-hidden />
    </a>
  )
}

function QuickLinks({ data }) {
  const entries = [
    [
      Activity,
      '#status',
      tr('查题目状态', 'Task status'),
      tr('按题号查询或查看关注', 'Search and follow lemmas'),
    ],
    [Orbit, '#lemmas', tr('研究地图', 'Research map'), tr('探索引理之间的依赖', 'Trace proof dependencies')],
    [
      LibraryBig,
      '#library?state=available',
      tr('可领取引理', 'Available tasks'),
      data
        ? tr(number(data.available) + ' 条可选', 'Choose from ' + number(data.available))
        : tr('浏览引理库', 'Browse lemmas'),
    ],
    [
      ClipboardCheck,
      '#records',
      tr('核验日志', 'Verification log'),
      tr('查看公开核验结果', 'Check public verdicts'),
    ],
  ]
  return (
    <nav className="home-tools" aria-label={tr('研究快捷入口', 'Quick access')}>
      {entries.map(([Icon, href, title, hint]) => (
        <a key={href} href={href} title={hint}>
          <Icon size={26} strokeWidth={1.45} aria-hidden />
          <span>
            <strong>{title}</strong>
            <small>{hint}</small>
          </span>
          <ChevronRight size={17} aria-hidden />
        </a>
      ))}
    </nav>
  )
}

function LiveAgents() {
  const count = useSyncExternalStore(subscribeAgents, liveAgents)
  return (
    <span className="hero-counter">
      <b>{count}</b> {tr('在研 Agent', 'active agents')}
    </span>
  )
}

export function GoldbachPrelude({ data, hash, credits }) {
  const panel = useRef(null),
    viewport = useRef(null),
    layer = useRef(null)
  const driver = useRef(null)
  const [fieldHover, setFieldHover] = useState(null)
  const [fieldFocus, setFieldFocus] = useState(null)
  const [chapter, setChapter] = useState(0)
  const [paused, setPaused] = useState(false)
  const level = useSyncExternalStore(subscribeEffects, effectsLevel)
  const reduced = level === 'low'
  const still = paused || reduced
  // Restoring motion can extend a just-finished CSS animation from 0ms back
  // to its original duration. Settle only entrance effects before painting.
  const resume = useRef(restoringPosition())
  useLayoutEffect(() => {
    if (resume.current && !still) {
      for (const animation of panel.current.getAnimations?.({ subtree: true }) ?? []) {
        if (['sky-dawn', 'sky-text'].includes(animation.animationName)) animation.finish()
      }
    }
    resume.current = still
  }, [still])
  const highlighted = chapter === routeChapter ? (fieldHover ?? fieldFocus) : null
  const line = useMovingLine(chapter)
  const model = useMemo(() => {
    if (!data) return null
    // The map owns error reporting and retries. Its optional preview must
    // never take down the desk, search, or the first three scenes.
    try {
      return routePreview(researchMap(data, mainPrograms).tracks)
    } catch {
      return null
    }
  }, [data])
  const renderState = useRef({})
  const go = (index) => driver.current?.go(index)
  const prepare = (index) => driver.current?.preparePhoto(index)
  useLayoutEffect(() => {
    renderState.current = { model, still, highlighted, level }
    driver.current?.refresh()
  }, [model, still, highlighted, level])

  // Keep native scrolling, anchor navigation and browser history in charge.
  useLayoutEffect(() => {
    const block = panel.current,
      sticky = viewport.current,
      canvas = layer.current
    const stage = canvas.parentElement
    const copy = stage.querySelector('.prelude-opening .prelude-copy')
    const scenes = stage.querySelectorAll('.prelude-scene')
    // All chapters occupy the same viewport, so loading="lazy" alone would
    // fetch every portrait. Give each mounted image its URL once, and decode
    // the actual element ahead of the cut instead of creating a second Image.
    const photos = Array.from(scenes, (scene) => scene.querySelector('img[data-photo]'))
    function preparePhoto(index, selected = false) {
      const image = photos[index]
      if (!image || (!selected && navigator.connection?.saveData)) return
      if (selected) image.fetchPriority = 'high'
      if (image.hasAttribute('src')) return
      image.src = image.dataset.photo
      // A cancelled decode on unmount must not affect navigation. Native
      // painting and alt text still work when decode is not available.
      image.decode?.().catch(() => {})
    }
    const articles = Array.from(scenes, (scene) => scene.querySelector('article'))
    const offsets = Array.from(scenes, (scene) =>
      scene.querySelector('.history-script,.reportage-copy,.verification-copy'),
    )
    const buttons = sticky.querySelectorAll('.prelude-nav button')
    const bar = sticky.querySelector('.prelude-progress')
    // A deep link to a board starts below the introduction. Wait for its
    // first intersection before allocating the particle and raster caches.
    let sky
    const photo = stage.querySelector('.field-photo')
    let frame = 0,
      active = false,
      resized = true,
      moved = true,
      clock = 0,
      last = 0,
      share = 1,
      step = 0,
      progress = 0,
      position = 0,
      heldAt,
      skyVisible = false,
      jump = true
    let top = 0,
      travel,
      extra = [],
      previousModel,
      previousLevel,
      due,
      detail
    const root = document.documentElement
    const wake = () => {
      if (!frame && active && !document.hidden) frame = requestAnimationFrame(draw)
    }
    function scroll() {
      moved = true
      wake()
    }
    function measure() {
      resized = true
      scroll()
    }
    function draw(time) {
      frame = 0
      if (!active || document.hidden) return
      if (sky === undefined) {
        sky = createSky(canvas)
        stage.toggleAttribute('data-no-sky', !sky)
      }
      const { model, still, level } = renderState.current
      // Preserve the scroll position and pause setting across quality changes.
      if (level !== previousLevel) {
        previousLevel = level
        due = pacer(120)
        detail = sharpness()
        share = 1
        resized = true
      }
      const animate = !still
      if (animate && !due(time) && !moved && !resized) {
        wake()
        return
      }
      const wanted = animate && skyVisible ? detail(time) : share
      if (resized || wanted !== share || model !== previousModel) {
        share = wanted
        top = parseFloat(getComputedStyle(sticky).top) || 0
        const distance = block.offsetHeight - sticky.offsetHeight
        // Changing the motion preference or rotating the device must never
        // scroll the page. Keep a manually selected frame until the next move.
        if (travel <= 1 && distance > 1 && step) heldAt = window.scrollY
        travel = distance
        sky?.resize(model, share, level)
        previousModel = model
        resized = false
      }
      if (moved) {
        if (heldAt !== window.scrollY) heldAt = undefined
        progress = scrollProgress(top - block.getBoundingClientRect().top, heldAt == null ? travel : 0, step)
        if (
          !step &&
          travel > 1 &&
          window.scrollY > 0 &&
          progress < chapters[1] &&
          !navigator.connection?.saveData
        ) {
          preparePhoto(1)
        }
      }
      const elapsed = Math.min(time - last, 70)
      // The sky, caption and progress rail use a single reversible playhead.
      // Pausing freezes the sky's clock but still allows manual scrubbing.
      if (jump || position !== progress) {
        position = jump || !animate || travel <= 1 ? progress : followScroll(position, progress, elapsed)
        jump = false
        const caption = captionAt(position)
        if (step !== caption.chapter) {
          const direction = Math.sign(caption.chapter - step)
          step = caption.chapter
          preparePhoto(step, true)
          if (travel > 1 && !navigator.connection?.saveData) preparePhoto(step + direction)
          sticky.style.setProperty('--chapter-extra', extra[step] + 'px')
          setChapter(step)
        }
        const scene = scenes[step]
        scene.style.opacity = String(caption.opacity)
        scene.style.translate = caption.y ? '0 ' + caption.y + 'px' : ''
        offsets[step]?.style.setProperty('--reading-offset', readingOffset(position, step) + 'px')
        // Only move keyboard focus if its own control is about to disappear.
        const focused = document.activeElement
        const faded = caption.opacity < 0.15
        if (
          stage.contains(focused) &&
          (faded || !scene.contains(focused)) &&
          focused.matches(':focus-visible')
        ) {
          buttons[step].focus({ preventScroll: true })
        }
        stage.toggleAttribute('inert', faded)
        skyVisible = !!sky && (caption.opacity < 1 || step === routeChapter)
        // Set on the bar itself. Any higher and everything below is restyled.
        bar.style.setProperty('--journey', String(position))
      }
      if (animate) clock += elapsed * 0.001
      last = time
      // The opening photo and reading plates cover the canvas completely.
      if (skyVisible) sky.draw(position, clock, renderState.current.highlighted, animate)
      moved = false
      if (animate && (skyVisible || position !== progress)) wake()
    }
    function go(index, instant = false) {
      if (index < 0 || index >= chapters.length) return
      preparePhoto(index, true)
      heldAt = undefined
      jump = instant || renderState.current.still
      if (resized) {
        top = parseFloat(getComputedStyle(sticky).top) || 0
        travel = block.offsetHeight - sticky.offsetHeight
      }
      if (travel <= 1) {
        sticky.style.setProperty('--chapter-extra', extra[index] + 'px')
        step = index
        setChapter(index)
        // An explicit choice on a short screen can place the new heading
        // above the viewport. Reveal it without scrolling a nested element.
        if (instant || block.getBoundingClientRect().top < 0) {
          window.scrollTo({ top: 0, behavior: jump ? 'instant' : 'smooth' })
        }
        scroll()
        return
      }
      const y = window.scrollY + block.getBoundingClientRect().top - top + chapters[index] * travel
      window.scrollTo({
        top: index === 0 ? 0 : y,
        behavior: jump ? 'instant' : 'smooth',
      })
    }
    // On narrow or short screens the full introduction can be taller than
    // its slot. Scroll the excess with the document before pinning the sky.
    const fitContent = () => {
      const photoHeight = getComputedStyle(photo).position === 'absolute' ? 0 : photo.offsetHeight
      const height = stage.clientHeight
      const intro = Math.max(0, copy.offsetHeight + photoHeight + 36 - height)
      extra = articles.map((article) => (article ? Math.max(0, article.offsetHeight - height) : 0))
      sticky.style.setProperty('--intro-extra', intro + 'px')
      sticky.style.setProperty('--chapter-extra', extra[step] + 'px')
      block.toggleAttribute(
        'data-long-read',
        extra.some((value) => value > 1),
      )
    }
    // The first observation runs after layout, before paint. Reading the
    // entire stage in the mount effect forces an extra synchronous layout.
    const resize = new ResizeObserver(() => {
      fitContent()
      block.toggleAttribute('data-fitted', true)
      measure()
    })
    resize.observe(block)
    resize.observe(sticky)
    resize.observe(canvas)
    resize.observe(copy)
    resize.observe(photo)
    for (const article of articles) if (article) resize.observe(article)
    const style = new MutationObserver(measure)
    style.observe(root, { attributes: true, attributeFilter: ['data-theme', 'style'] })
    const visibility = new IntersectionObserver(([entry]) => {
      active = entry.isIntersecting
      jump = true
      if (active) measure()
    })
    visibility.observe(block)
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('resize', measure)
    document.addEventListener('visibilitychange', scroll)
    driver.current = { go, preparePhoto, refresh: scroll }
    measure()
    return () => {
      resize.disconnect()
      style.disconnect()
      visibility.disconnect()
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('resize', measure)
      document.removeEventListener('visibilitychange', scroll)
      cancelAnimationFrame(frame)
      driver.current = null
    }
  }, [])

  const previousHash = useRef(hash)
  useLayoutEffect(() => {
    const changed = previousHash.current !== hash
    previousHash.current = hash
    if (hash !== '#try' && hash !== '#top' && hash !== '') return
    const reveal = () => driver.current?.go(0, true)
    if (changed && !restoringPosition()) reveal()
    window.addEventListener('goldbach:revisit', reveal)
    return () => window.removeEventListener('goldbach:revisit', reveal)
  }, [hash])
  const scene = (idx, cls) => ({
    className: 'prelude-scene ' + cls,
    inert: chapter !== idx,
    'aria-hidden': chapter !== idx,
  })
  return (
    <section ref={panel} className="prelude" aria-labelledby="page-title" data-still={still}>
      <div ref={viewport} className="prelude-viewport" data-chapter={chapter}>
        <div className="prelude-stage">
          <canvas ref={layer} aria-hidden="true" />
          <div {...scene(0, 'prelude-opening')}>
            <div className="prelude-copy">
              <div className="hero-lead-bar">
                <CreditsLine credits={credits} />
              </div>
              <h1 id="page-title">
                {tr(
                  <>
                    数千Agent合作攀登
                    <br />
                    证明强哥德巴赫猜想
                  </>,
                  'Goldbach’s Conjecture',
                )}
              </h1>
              <p className="hero-question">
                {tr(
                  '每个大于 2 的偶数，是否都可以拆成两个素数的和吗？',
                  'Is every even > 2 a sum of two primes?',
                )}
              </p>
              <p className="conjecture-origin">
                {tr(
                  '1742 年，哥德巴赫把这个问题寄给欧拉。欧拉深信它是真的，却坦言自己无法证明。这个谜题，从此悬而未决。',
                  'In 1742, Goldbach posed this puzzle to Euler. Euler believed it was true but could not prove it. It remains open.',
                )}
              </p>
              <GoldbachIntro />
              <OriginNote credits={credits} showOrigin={false} />
              <p className="hero-counters">
                <span className="hero-counter">
                  <b>{number(data?.desk?.sessions)}</b> {tr('次累计会话', 'total sessions')}
                </span>
                <span className="hero-counter">
                  <b>{number(data?.available)}</b> {tr('条引理可领取', 'lemmas available')}
                </span>
                <LiveAgents />
              </p>
              <div className="prelude-actions hero-links">
                <a
                  href={'/?lang=' + lang + '#join'}
                  className="prelude-link"
                  onPointerEnter={enterAction}
                  onPointerLeave={leaveAction}
                >
                  {tr('参与研究', 'Participate')}
                  <ArrowRight size={18} aria-hidden />
                </a>
                <DiscussionLink />
                <a href="#community" className="text-link hero-activity-link">
                  {tr('查看实时动态', 'Follow live activity')} <span aria-hidden="true">→</span>
                </a>
              </div>
            </div>
            <FieldPhoto />
          </div>
          <div {...scene(1, 'prelude-history')}>
            <HistoryFrame entry={archive[0]} />
          </div>
          <div {...scene(2, 'prelude-history')}>
            <HistoryFrame entry={archive[1]} />
          </div>
          <div {...scene(3, 'prelude-reportage')}>
            <Reportage />
          </div>
          <div {...scene(4, 'prelude-verification')}>
            <VerificationStory counts={data?.counts} />
          </div>
          <div {...scene(routeChapter, 'prelude-network')}>
            <div className="prelude-map-heading">
              <h2>{tr('哥德巴赫研究路线', 'Research routes')}</h2>
              <p>
                {model?.count > 0
                  ? tr(
                      `${number(model.count)} 条研究路线 · 点选星体探索代表路线`,
                      `${number(model.count)} routes · Select a planet to explore`,
                    )
                  : tr('从引理出发，追踪证明的依赖', 'Explore lemmas and their dependencies')}
              </p>
            </div>
            <MapLink>{tr('打开完整地图', 'Open full map')}</MapLink>
            {model?.choices.map(
              ({ key, route }, i) =>
                route && (
                  <a
                    key={key}
                    href={'#route=' + encodeURIComponent(route.id)}
                    className={'prelude-field prelude-field-' + i}
                    data-field={i}
                    data-lit={highlighted === i ? 'true' : undefined}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') setFieldHover(i)
                    }}
                    onPointerLeave={() => setFieldHover(null)}
                    onFocus={() => setFieldFocus(i)}
                    onBlur={() => setFieldFocus(null)}
                    title={route.title[lang]}
                    aria-label={
                      (mainPrograms.get(key) ?? tr('其他方向', 'Other fields')) + ' · ' + route.title[lang]
                    }
                  >
                    <strong>
                      {mainPrograms.get(key) ?? tr('其他方向', 'Other fields')}
                      <ArrowUpRight size={15} aria-hidden />
                    </strong>
                    <small>{route.title[lang]}</small>
                  </a>
                ),
            )}
          </div>
        </div>
        <div className="prelude-rail">
          <i className="prelude-progress" aria-hidden />
          <div
            ref={line}
            className="prelude-nav"
            role="group"
            aria-label={tr('首页章节', 'Introduction chapters')}
          >
            {steps.map((label, i) => (
              <button
                key={i}
                type="button"
                onPointerEnter={() => prepare(i)}
                onFocus={() => prepare(i)}
                onClick={() => go(i)}
                aria-current={chapter === i ? 'step' : undefined}
                aria-label={label}
              >
                <span>0{i + 1}</span>
                <strong className="prelude-step">{label}</strong>
                <strong className="prelude-mini">{shortSteps[i]}</strong>
              </button>
            ))}
          </div>
          {!reduced && (
            <span className="scroll-hint" aria-hidden>
              <Mouse size={15} />
              {tr('滚动或点选章节', 'Scroll or choose a chapter')}
            </span>
          )}
          <div className="prelude-controls">
            {!reduced && (
              <button
                type="button"
                aria-label={
                  paused
                    ? tr('继续开场动画', 'Resume introduction animation')
                    : tr('暂停开场动画', 'Pause introduction animation')
                }
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? <Play size={15} /> : <Pause size={15} />}
              </button>
            )}
            <button
              type="button"
              aria-label={tr('上一幕', 'Previous scene')}
              disabled={chapter === 0}
              onClick={() => go(chapter - 1)}
            >
              <ArrowLeft size={17} />
            </button>
            <button
              type="button"
              aria-label={
                chapter === routeChapter
                  ? tr('进入研究概览', 'Go to research overview')
                  : tr('下一幕', 'Next scene')
              }
              onClick={() =>
                chapter === routeChapter
                  ? document
                      .getElementById('research-overview')
                      ?.scrollIntoView({ behavior: still ? 'instant' : 'smooth' })
                  : go(chapter + 1)
              }
            >
              {chapter === routeChapter ? <ArrowDown size={17} /> : <ArrowRight size={17} />}
            </button>
          </div>
        </div>
        <QuickLinks data={data} />
      </div>
    </section>
  )
}
