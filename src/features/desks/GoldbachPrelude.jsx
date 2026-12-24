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
  MoveHorizontal,
  LibraryBig,
  ClipboardCheck,
  RefreshCw,
} from 'lucide-react'
import { lang, locale, tr } from '../../js/config.mjs'
import { GoldbachIntro, DiscussionLink } from '../../content/Introduction'
import { CreditsLine, OriginNote } from '../../components/WebContent'
import { researchMap } from '../../js/overview.mjs'
import { mainPrograms } from './profile'
import { enterAction, leaveAction } from './accents'
import { restoringPosition } from './location'
import { bindOrbit } from './orbit.mjs'
import { useMovingLine } from './useMovingLine'
import { effectsLevel, subscribeEffects } from '../../js/effects.mjs'
import { pacer, sharpness } from '../../js/frames.mjs'
import { createSky } from './prelude-sky.mjs'
import hua from './Hua_Luogeng_1956-color.webp'
import chen from './Chen_Jingrun-color.webp'
import chenReading from './chen-reading-color.webp'
import {
  pairPage,
  primePairs,
  exampleLimit,
  chapters,
  captionAt,
  followScroll,
  routePreview,
} from './prelude.mjs'

const steps = tr(
  ['猜想', '华罗庚的讨论班', '陈景润的七年', '徐迟笔下的陈景润', '研究路线'],
  ['Conjecture', 'Hua’s seminar', 'Chen’s seven years', 'Xu Chi on Chen', 'Research routes'],
)
const shortSteps = tr(['猜想', '华罗庚', '陈景润', '徐迟', '路线'], ['Idea', 'Hua', 'Chen', 'Xu Chi', 'Map'])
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
          src={chenReading}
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
        <img src={entry.photo} alt={entry.credit} decoding="async" fetchPriority="low" />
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

export function GoldbachPrelude({ data, hash, credits }) {
  const panel = useRef(null),
    viewport = useRef(null),
    layer = useRef(null)
  const driver = useRef(null)
  const planet = useRef(null)
  const [fieldHover, setFieldHover] = useState(null)
  const [fieldFocus, setFieldFocus] = useState(null)
  const [chapter, setChapter] = useState(0)
  const [trying, setTrying] = useState(hash === '#try')
  const [selected, setSelected] = useState(0)
  function selectPair(index) {
    if (index === selected) driver.current?.replayPair?.()
    setSelected(index)
  }
  function pointAtPair(event) {
    const el = event.currentTarget
    const click = event.type === 'click'
    if (!click && event.pointerType !== 'mouse') return
    const index =
      event.target === el ? driver.current?.pickPair?.(event.clientX, event.clientY, click ? 18 : 10) : -1
    el.toggleAttribute('data-on-arc', index >= 0)
    if (index >= 0) {
      if (click) selectPair(index)
      else setSelected(index)
    }
  }
  const [n, setN] = useState(100)
  const [field, setField] = useState('100')
  const [page, setPage] = useState(0)
  const all = useMemo(() => primePairs(n), [n])
  const pageCount = Math.ceil(all.length / 6)
  const example = useMemo(() => ({ n, pairs: pairPage(all, page) }), [n, page, all])
  const pairs = example.pairs
  const valid =
    /^\d+$/.test(field) && Number(field) >= 4 && Number(field) <= exampleLimit && Number(field) % 2 === 0
  function solve(e) {
    e.preventDefault()
    if (!valid) return
    setN(Number(field))
    setSelected(0)
    setPage(0)
    driver.current?.go(1, true)
  }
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
        if (['sky-dawn', 'sky-text', 'pair-answer'].includes(animation.animationName)) animation.finish()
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
  const go = (index, practice = false) => {
    setTrying(practice)
    driver.current?.go(index)
  }
  useLayoutEffect(() => {
    renderState.current = { model, selected, still, example, highlighted, level }
    driver.current?.refresh()
  }, [model, selected, still, example, highlighted, level])

  // Keep native scrolling, anchor navigation and browser history in charge.
  useLayoutEffect(() => {
    const block = panel.current,
      sticky = viewport.current,
      canvas = layer.current
    const stage = canvas.parentElement
    const copy = stage.querySelector('.prelude-opening .prelude-copy')
    const scenes = stage.querySelectorAll('.prelude-scene')
    const bar = sticky.querySelector('.prelude-progress')
    const sky = createSky(canvas)
    stage.toggleAttribute('data-no-sky', !sky)
    const orbit = bindOrbit(planet.current, () => !!sky && !renderState.current.still)
    let frame = 0,
      active = true,
      resized = true,
      moved = true,
      clock = 0,
      last = 0,
      share = 1,
      step = 0,
      progress = 0,
      position = 0,
      pinned = false,
      jump = true
    let top = 0,
      travel = 0,
      previousExample,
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
      const { model, selected, still, example, level } = renderState.current
      // Change the budget in place. Preserve the scroll position, dial pose,
      // chosen pair and the user's pause setting across quality changes.
      if (level !== previousLevel) {
        previousLevel = level
        due = pacer(level === 'balanced' ? 50 : 120)
        detail = sharpness()
        share = 1
        resized = true
      }
      const animate = !!sky && !still
      if (animate && !due(time) && !moved && !resized) {
        wake()
        return
      }
      const wanted = animate ? detail(time) : share
      if (resized || wanted !== share || model !== previousModel || example !== previousExample) {
        share = wanted
        top = parseFloat(getComputedStyle(sticky).top) || 0
        travel = block.offsetHeight - sticky.offsetHeight
        sky?.resize(model, example, share, level)
        previousExample = example
        previousModel = model
        resized = false
      }
      const next = !moved
        ? progress
        : travel > 1
          ? Math.max(0, Math.min(1, (top - block.getBoundingClientRect().top) / travel))
          : chapters[step]
      progress = next
      if (moved) pinned = window.scrollY <= travel + 1
      const elapsed = Math.min(time - last, 70)
      // The sky, caption and progress rail use a single reversible playhead.
      // Pausing freezes the sky's clock but still allows manual scrubbing.
      if (jump || position !== progress) {
        position = jump || !animate || travel <= 1 ? progress : followScroll(position, progress, elapsed)
        jump = false
        const caption = captionAt(position)
        if (step !== caption.chapter) {
          if (step === 1) setTrying(false)
          step = caption.chapter
          setChapter(step)
        }
        const scene = scenes[step]
        // A reader may stop anywhere in the quotation. Never leave the sky
        // showing through the text or disable its reading link mid-scroll.
        const reading = scene.classList.contains('prelude-reportage')
        scene.style.opacity = reading ? '1' : String(caption.opacity)
        scene.style.translate = !reading && caption.y ? '0 ' + caption.y + 'px' : ''
        // Keep faded controls out of the tab order. The rail stays usable.
        stage.toggleAttribute('inert', !reading && caption.opacity < 0.15)
        // Set on the bar itself. Any higher and everything below is restyled.
        bar.style.setProperty('--journey', String(position))
      }
      if (animate) clock += elapsed * 0.001
      last = time
      const pose = orbit.tick(elapsed * 0.001, animate)
      sky?.draw(position, clock, selected, pose, renderState.current.highlighted, animate)
      moved = false
      if (animate) wake()
    }
    function go(index, instant = false) {
      if (index < 0 || index >= chapters.length) return
      jump = instant || renderState.current.still
      if (resized) {
        top = parseFloat(getComputedStyle(sticky).top) || 0
        travel = block.offsetHeight - sticky.offsetHeight
      }
      if (travel <= 1) {
        if (instant) window.scrollTo({ top: 0, behavior: 'instant' })
        step = index
        setChapter(index)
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
    const fitIntro = () => {
      const room = stage.clientHeight * (matchMedia('(max-width:760px)').matches ? 0.5 : 1)
      const extra = Math.max(0, Math.ceil(copy.offsetHeight + 36 - room))
      sticky.style.setProperty('--intro-extra', extra + 'px')
    }
    fitIntro()
    const resize = new ResizeObserver(() => {
      fitIntro()
      // Reduced motion or a short viewport removes the scroll track in CSS.
      // Preserve the displayed chapter across that change. Use the previous
      // position because the shorter page may have already clamped scrollY.
      measure()
      if (!active || !pinned || !step) return
      const hadTrack = travel > 1
      const hasTrack = block.offsetHeight - sticky.offsetHeight > 1
      if (hadTrack !== hasTrack) go(step, true)
    })
    resize.observe(block)
    resize.observe(sticky)
    resize.observe(canvas)
    resize.observe(copy)
    const style = new MutationObserver(measure)
    style.observe(root, { attributes: true, attributeFilter: ['data-theme', 'style'] })
    const visibility = new IntersectionObserver(([entry]) => {
      active = entry.isIntersecting
      if (active) measure()
    })
    visibility.observe(block)
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('resize', measure)
    document.addEventListener('visibilitychange', scroll)
    driver.current = { go, refresh: scroll, pickPair: sky?.pickPair, replayPair: sky?.replayPair }
    measure()
    return () => {
      orbit.destroy()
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

  useLayoutEffect(() => {
    if (hash !== '#try' && hash !== '#top' && hash !== '') return
    const reveal = () => {
      setTrying(hash === '#try')
      driver.current?.go(hash === '#try' ? 1 : 0, true)
    }
    // Only #try needs to wait for the outer section to reset its scroll.
    // A delayed jump to zero can undo an immediate Enter on the dial.
    const restore = restoringPosition() && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const jump = hash === '#try' && !restore ? requestAnimationFrame(reveal) : 0
    if (!jump && !restore) reveal()
    window.addEventListener('goldbach:revisit', reveal)
    return () => {
      window.removeEventListener('goldbach:revisit', reveal)
      cancelAnimationFrame(jump)
    }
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
                  '每个不小于 4 的偶数，都是两个素数之和吗？',
                  'Is every even integer of at least 4 a sum of two primes?',
                )}
              </p>
              <GoldbachIntro />
              <OriginNote credits={credits} showOrigin={false} />
              <p className="hero-counters">
                <b>{number(data?.desk?.sessions)}</b> {tr('次累计会话', 'agent sessions so far')}{' '}
                <span>·</span> <b>{number(data?.available)}</b>{' '}
                {tr('条引理可领取', 'lemmas available to claim')}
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
            <button
              type="button"
              className="orbit-trigger"
              ref={planet}
              aria-describedby={still ? undefined : 'orbit-help'}
              onClick={() => go(1, true)}
              aria-label={tr('体验素数配对，拆分偶数 ' + n, 'Explore prime pairs for ' + n)}
            >
              <span className="prelude-equation" aria-hidden>
                <i>p</i>
                <span>+</span>
                <i>q</i>
                <span>=</span>
                <i>n</i>
              </span>
              <span className="orbit-try">
                {tr('试着拆分 ' + n, 'Try splitting ' + n)} <ArrowDown size={14} aria-hidden />
              </span>
              {!still && (
                <span className="orbit-help" id="orbit-help">
                  <MoveHorizontal size={15} aria-hidden />
                  {tr('拖动旋转', 'Drag to rotate')}
                  <span className="sr-only">
                    {tr('，也可以使用左右方向键', ' or use left and right arrow keys')}
                  </span>
                </span>
              )}
            </button>
          </div>
          <div
            {...scene(1, trying ? 'prelude-sums' : 'prelude-history')}
            onPointerMove={trying ? pointAtPair : undefined}
            onClick={trying ? pointAtPair : undefined}
          >
            {!trying ? (
              <HistoryFrame entry={archive[0]} />
            ) : (
              <>
                <div className="prelude-copy">
                  <div className="prelude-eyebrow">
                    {tr('素数配对 · 不计顺序', 'Prime pairs · Order ignored')}
                  </div>
                  <h2>
                    {tr(
                      n + ' 有 ' + all.length + ' 种拆法',
                      all.length + (all.length === 1 ? ' way' : ' ways') + ' to make ' + n,
                    )}
                  </h2>
                  <form className="even-picker" onSubmit={solve}>
                    <input
                      aria-label={tr('要拆分的偶数', 'Even number')}
                      value={field}
                      type="text"
                      spellCheck="false"
                      inputMode="numeric"
                      maxLength={5}
                      autoComplete="off"
                      aria-invalid={!valid}
                      aria-describedby="pair-help"
                      onChange={(e) => setField(e.target.value)}
                    />
                    <button type="submit" disabled={!valid}>
                      {tr('拆分', 'Split')} <ArrowRight size={15} aria-hidden />
                    </button>
                  </form>
                  <p id="pair-help" aria-live="polite">
                    {valid
                      ? tr(
                          '输入 4 到 10,000 的偶数，点选素数对或弧线。',
                          'Try an even number from 4 to 10,000. Pick a pair or an arc.',
                        )
                      : tr('请输入 4 到 10,000 之间的偶数。', 'Enter an even number from 4 to 10,000.')}
                  </p>
                  <div
                    className="prelude-options"
                    role="group"
                    aria-label={tr('选择一组素数', 'Select a prime pair')}
                  >
                    {pairs.map((p, i) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={i === selected}
                        onClick={() => selectPair(i)}
                        onPointerEnter={(e) => {
                          if (e.pointerType === 'mouse') setSelected(i)
                        }}
                        onFocus={() => setSelected(i)}
                      >
                        {p} <span>+</span> {n - p}
                      </button>
                    ))}
                  </div>
                  {all.length > 6 && (
                    <button
                      type="button"
                      className="pair-more"
                      onClick={() => {
                        setSelected(0)
                        setPage((page + 1) % pageCount)
                      }}
                    >
                      <RefreshCw size={14} />
                      {tr('换一组', 'Next set')} · {page + 1} / {pageCount}
                    </button>
                  )}
                </div>
                <output className="prelude-sum" aria-live="polite">
                  <span key={n + '-' + pairs[selected]}>
                    {pairs[selected]} + {n - pairs[selected]} = {n}
                  </span>
                </output>
              </>
            )}
          </div>
          <div {...scene(2, 'prelude-history')}>
            <HistoryFrame entry={archive[1]} />
          </div>
          <div {...scene(3, 'prelude-reportage')}>
            <Reportage />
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
                onClick={() => go(i)}
                aria-current={chapter === i && !(i === 1 && trying) ? 'step' : undefined}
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
