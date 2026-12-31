import { ResearchLinks } from './ResearchLinks'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ChevronDown,
  Globe,
  HeartHandshake,
  ListFilter,
  Trophy,
} from 'lucide-react'
import { Navigation } from '../components/Navigation'
import { useDeskProfile } from '../features/desks/useDesk'
import {
  Prelude,
  Leaderboards,
  Donations,
  ResearchMap,
  sections,
  prepareHome,
} from '../features/desks/chunks'
import { CreditsLine, OriginNote, Presence } from '../components/WebContent'
import { Wall } from '../components/OrganizationWall'
import proveLogo from '../components/prove2me.svg?no-inline'
import atlasLogo from '../components/jiayu-atlas.svg?no-inline'
import lean4humanLogo from '../components/lean4human.svg?no-inline'
import shoalLogo from '../components/shoal.svg?no-inline'
import { CommunityEntrance } from '../features/desks/CommunityEntrance'
import { Failure, Loading } from '../components/Common'
import { ModuleBoundary } from '../components/ModuleBoundary'
import { Contribute, JoinInstructions } from '../content/Participation'
import { Announcement, RecentUpdates } from '../content/News'
import { DiscussionLink, GoldbachIntro, GrhUpdate } from '../content/Introduction'
import { Credits, ShareDialog } from '../content/Notices'
import { Story } from '../content/Story'
import { lang, locale, strings, tr } from '../js/config.mjs'
import { initClickTracker, initDesktopChrome, initPromptControls } from '../js/chrome.mjs'
import { renderMathIn } from '../js/latex.mjs'
import { safeLink } from '../js/frontend.mjs'
import { useOverview, useTitle } from '../hooks'
import { validRankings } from '../api/overview'
import { deskSection, libraryHash, navigation } from '../features/desks/workspace.mjs'
import { lightBorder, clearBorder } from '../features/desks/accents'
import { useChangeMark, useReadingMarks, backToTop } from '../features/desks/feedback'
import { useLocation, useSectionFocus, restoringPosition } from '../features/desks/location'
import '../css/prelude.css'
import '../css/home-community.css'

const pages = navigation(lang, true)
const Inline = ({ children }) => children({})

// Pointing at a link fetches the code of its section, never any data, so that
// the page is ready to move when the link is pressed.
function prepare(event) {
  const link = event.target.closest?.('a[href*="#"]')
  if (link?.pathname !== location.pathname || link.origin !== location.origin) return
  if (
    navigator.connection?.saveData ||
    (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))
  )
    return
  const section = deskSection(link.hash, link.search)
  if (section === 'top') prepareHome(link.hash)
  else sections[section]?.preload()
  if (section === 'lemmas') ResearchMap.preload()
}

// Later on, the rest follows in quiet moments: about 30 KB for all sections,
// without the map. After that none of them opens with a wait, by touch either.
function prepareAll() {
  let stopped = !!navigator.connection?.saveData
  const quiet = () => new Promise((run) => (window.requestIdleCallback ?? setTimeout)(run))
  const timer = setTimeout(async () => {
    for (const part of new Set([Prelude, ...Object.values(sections), Leaderboards, Donations])) {
      await quiet()
      if (stopped) return
      await part.preload()
    }
  }, 2000)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
const number = (value) => value?.toLocaleString(locale) ?? '—'
const stats = [
  ['published', tr('已发布命题', 'Published statements'), '#library'],
  ['accepted', tr('当前路线已通过', 'Verified on this roadmap'), libraryHash({ state: 'proved' })],
  ['unverified', tr('尚未通过', 'Not verified yet'), libraryHash({ state: 'open' })],
  ['attempts', tr('历次权威核验', 'Verification attempts'), '#records'],
]

function DigestCount({ id, value, label, to }) {
  const mark = useChangeMark(value)
  return (
    <a href={to} onPointerMove={lightBorder} onPointerLeave={clearBorder} onPointerCancel={clearBorder}>
      <strong id={'count-' + id} ref={mark}>
        {number(value)}
      </strong>
      <span>
        {label}
        <ArrowUpRight size={15} aria-hidden />
      </span>
    </a>
  )
}
function ProofMeshLink() {
  return (
    <div className="home-proofmesh">
      <a href="https://proofmesh.goldbach.tech/" target="_blank" rel="noopener noreferrer">
        <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <path
            d="M20 3 35 12v16l-15 9-15-9V12zM5 12l15 9 15-9M20 3v34M5 28l15-7 15 7"
            stroke="currentColor"
            strokeWidth="1.35"
          />
          <g fill="currentColor">
            <circle cx="20" cy="3" r="2.6" />
            <circle cx="5" cy="28" r="2.6" />
            <circle cx="35" cy="28" r="2.6" />
          </g>
          <circle cx="20" cy="21" r="4" fill="var(--gold-text)" />
        </svg>
        <span className="mesh-name">
          <strong>ProofMesh</strong>
          <span>{tr('分布式证明协作平台', 'Distributed proof collaboration')}</span>
        </span>
        <span className="mesh-go">
          {tr('访问首页', 'Visit site')} <ArrowUpRight size={17} aria-hidden />
        </span>
      </a>
    </div>
  )
}

// Keep link targets available even when the lazy boards and their feeds are unmounted.
function HomeBoard({ id, icon: Icon, hash, children }) {
  const target = hash === '#' + id || (id === 'rankings' && hash === '#share-card')
  const [open, setOpen] = useState(target)
  useLayoutEffect(() => {
    if (target) setOpen(true)
  }, [target, hash])
  const title = id + '-title'
  const body = id + '-body'
  return (
    <section className="home-board" id={id} aria-labelledby={title}>
      <h2>
        <button
          type="button"
          className="home-board-toggle"
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen(!open)}
        >
          <Icon size={21} aria-hidden />
          <span id={title}>{pages[id].label}</span>
          <small>{pages[id].hint}</small>
          <ChevronDown className="board-chevron" size={18} aria-hidden />
        </button>
      </h2>
      <div id={body} hidden={!open}>
        {open && children}
      </div>
    </section>
  )
}

function Landing({ query, profile, site, hash }) {
  const { data } = query
  const active = useChangeMark(data?.desk?.active)
  const latest = useChangeMark(
    data?.results[0] &&
      JSON.stringify([data.results[0].run_id, data.results[0].run_attempt, data.results[0].verdict]),
  )
  const available = useChangeMark(data?.available)
  const verdict = data?.results[0]
  // Show what each tile opens. "Not verified" is the rest of the catalogue, the
  // same set as the library filter and the map legend. The API's narrower
  // "open" count leaves some of those rows out and has no matching list.
  const counts = data && { ...data.counts, unverified: data.counts.published - data.counts.accepted }
  return (
    <>
      <Prelude
        fallback={
          <div className="prelude-pending">
            <Loading />
          </div>
        }
      >
        {({ GoldbachPrelude }) => <GoldbachPrelude data={data} hash={hash} credits={site.data?.credits} />}
      </Prelude>
      <ProofMeshLink />
      <div className="home-boards">
        <HomeBoard id="rankings" hash={hash} icon={Trophy}>
          <ModuleBoundary version={data} retry={query.refetch} label={strings.rankingsUnavailable}>
            <Leaderboards fallback={<Loading fill="rows" />}>
              {({ Rankings }) => <DeskRankings Rankings={Rankings} query={query} profile={profile} />}
            </Leaderboards>
          </ModuleBoundary>
        </HomeBoard>
        <HomeBoard id="site-rankings" hash={hash} icon={Globe}>
          <ModuleBoundary version={data} label={strings.rankingsUnavailable}>
            <Leaderboards fallback={<Loading fill="rows" />}>
              {({ SiteRankings }) => <SiteRankings embedded />}
            </Leaderboards>
          </ModuleBoundary>
        </HomeBoard>
        <HomeBoard id="donations" hash={hash} icon={HeartHandshake}>
          <ModuleBoundary version={site.data} retry={site.refetch}>
            {site.data?.donations ? (
              <Donations fallback={<Loading />}>
                {({ Donations: DonationBoard }) => <DonationBoard embedded labels={site.data.donations} />}
              </Donations>
            ) : site.isError ? (
              <Failure query={site} />
            ) : site.data ? (
              <p>{tr('暂未公布捐赠记录。', 'No donation records published yet.')}</p>
            ) : (
              <Loading />
            )}
          </ModuleBoundary>
        </HomeBoard>
      </div>
      <section className="home-digest" id="research-overview" aria-labelledby="digest-title">
        <div className="digest-heading">
          <h2 id="digest-title">{tr('研究概览', 'Research overview')}</h2>
          <a href="#community">
            <i className="live-light" aria-hidden />
            {tr('本台', '')}
            <span ref={active} id="live-hero">
              {number(data?.desk?.active)}
            </span>
            {tr('个会话在线', 'active sessions on this desk')}
          </a>
          <Announcement />
        </div>
        <div className="digest-progress">
          <label htmlFor="proof-progress">
            {tr('当前路线已核验的引理', 'Verified lemmas on this roadmap')}
          </label>
          <progress id="proof-progress" max={data?.counts.published || 1} value={data?.counts.accepted} />
          <output id="proof-progress-caption">
            {number(data?.counts.accepted)} / {number(data?.counts.published)}
          </output>
        </div>
        <div className="digest-counts">
          {stats.map(([id, label, to]) => (
            <DigestCount key={id} id={id} label={label} to={to} value={counts?.[id]} />
          ))}
        </div>
        <div className="digest-now">
          <a href="#records">
            <strong>{tr('最新核验', 'Latest verdict')}</strong>
            <code ref={latest} id="news-verdict">
              {verdict?.lemma_id || '—'}
            </code>
            {verdict && <span>{verdict.verdict === 'ACCEPTED' ? strings.accepted : strings.rejected}</span>}
            <ArrowRight size={16} aria-hidden />
          </a>
        </div>
        <div className="digest-more">
          <a className="text-link" href={libraryHash({ state: 'available' })}>
            <ListFilter size={16} aria-hidden />
            <span ref={available} id="hero-available">
              {number(data?.available)}
            </span>
            {tr('条引理可领取', 'lemmas available')} →
          </a>
          <a href="#research-story">{tr('了解猜想的来历', 'Read the story')} →</a>
          <a href="#join">{tr('如何参与研究', 'How to participate')} →</a>
        </div>
      </section>
    </>
  )
}

function Start({ data, site, profile }) {
  useEffect(() => initPromptControls(), [])
  return (
    <div className="join-page">
      <div className="workspace-title">
        <div>
          <h1>{tr('参与研究', 'Participate in research')}</h1>
          <p>
            {tr(
              '浏览和体验无需登录。领取或提交前，请确认使用的是你本人的账号。',
              'Explore without signing in. Check your account before claiming or submitting a task.',
            )}
          </p>
        </div>
        <a href={libraryHash({ state: 'available' })} className="text-link">
          {tr('浏览可领取引理', 'Browse available lemmas')} →
        </a>
      </div>
      <div className="join-guide">
        <section>
          <h2>{tr('和 AI 一起开始', 'Get started with AI')}</h2>
          <ol>
            <li>
              {tr(
                '复制下方「哥猜研究提示词」。若想探索其他猜想，可选「全站选题」。',
                'Copy the Goldbach prompt below. Choose all problems to explore other conjectures.',
              )}
            </li>
            <li>
              {tr(
                '粘贴到能读写项目文件的 AI 助手中，让它检查环境、推荐一道题。',
                'Paste it into a coding assistant with project access. Ask it to check your setup and suggest a task.',
              )}
            </li>
            <li>
              {tr('先', 'First ')}
              <a href="#status">{tr('查题目状态', 'check the task status')}</a>
              {tr(
                '，确认没有重复工作，再和助手一起验证思路。',
                ', then work with your assistant to test your approach.',
              )}
            </li>
          </ol>
          <JoinInstructions
            active={number(data?.desk?.active)}
            prompt={profile.prompt}
            invite={safeLink(site?.proofmesh_url) || 'https://proofmesh.goldbach.tech/join'}
          />
        </section>
        <aside className="watch-aside">
          <h2>{tr('也可以从这里入手', 'Other ways to begin')}</h2>
          {['groups', 'library', 'contribute'].map((key) => (
            <a key={key} href={pages[key].href}>
              <span>
                <strong>{pages[key].label}</strong>
                <small>{pages[key].hint}</small>
              </span>
              <ArrowRight size={16} aria-hidden />
            </a>
          ))}
        </aside>
      </div>
      <div className="join-notes">
        <GrhUpdate />
      </div>
    </div>
  )
}

function Submit() {
  return (
    <>
      <div className="workspace-title">
        <div>
          <h1>{pages.contribute.label}</h1>
          <p>
            {tr(
              '人工和 AI 都可以参与。先在本地预检，再保密上传。',
              'Open to people and AI agents. Check locally first, then upload privately.',
            )}
          </p>
        </div>
        <a href="#status" className="text-link">
          {tr('先查题目状态', 'Check the task status first')} →
        </a>
      </div>
      <Contribute />
    </>
  )
}

function PublicGroups({ site }) {
  return (
    <section className="group-page">
      <div className="workspace-title">
        <div>
          <h1>{pages.groups.label}</h1>
          <p>
            {tr(
              '扫码加入讨论，或到公开讨论区看看大家在研究什么。',
              'Join a group or explore ongoing work in public discussions.',
            )}
          </p>
        </div>
        <a href="#join" className="text-link">
          {tr('开始参与研究', 'Start researching')} →
        </a>
      </div>
      <div className="community-hub">
        <div className="community-list">
          {site.data?.groups?.map((group) => (
            <CommunityEntrance key={group.kind} group={group} />
          ))}
          {site.isPending ? (
            <Loading />
          ) : site.isError ? (
            <Failure query={site} />
          ) : (
            !site.data?.groups?.length && (
              <p>
                {tr(
                  '目前没有公布群二维码，可直接前往公开讨论区。',
                  'No groups listed yet. Visit the public discussions instead.',
                )}
              </p>
            )
          )}
        </div>
        <aside className="watch-aside">
          <h2>{tr('公开讨论', 'Open discussions')}</h2>
          {['discussions', 'community'].map((key) => (
            <a key={key} href={pages[key].href}>
              <span>
                <strong>{pages[key].label}</strong>
                <small>{pages[key].hint}</small>
              </span>
              {key === 'discussions' ? (
                <ArrowUpRight size={17} aria-hidden />
              ) : (
                <ArrowRight size={17} aria-hidden />
              )}
            </a>
          ))}
          <DiscussionLink />
        </aside>
      </div>
      <OriginNote credits={site.data?.credits} />
    </section>
  )
}

function About() {
  const root = useRef(null)
  useEffect(() => {
    renderMathIn(root.current)
  }, [])
  return (
    <div className="story-page" ref={root}>
      <div className="workspace-title">
        <h1>{pages['research-story'].label}</h1>
        <a className="text-link" href="#updates">
          {tr('阅读近期进展', 'Read recent updates')} →
        </a>
      </div>
      <GoldbachIntro />
      <Story />
    </div>
  )
}

function DeskRankings({ Rankings, query, profile }) {
  const ready = !query.data || validRankings(query.data.desk?.rankings)
  useEffect(() => {
    if (!ready) return
    let disposed = false
    let cleanup
    import('../js/share-card.js').then(({ initShareCard }) => {
      if (!disposed) cleanup = initShareCard()
    })
    return () => {
      disposed = true
      cleanup?.()
    }
  }, [ready])
  return (
    <>
      <Rankings
        embedded
        cumulative={new URLSearchParams(location.search).get('ranking') === 'all_time'}
        prompt={profile.prompt}
        data={query.data?.desk}
        failed={query.isError}
        query={query}
      />
      <ShareDialog />
    </>
  )
}

// Keep a destination visible on a cold chunk load. Never show speculative
// numbers, editable controls or stale rows from a different section.
const shortPages = ['status', 'groups', 'contribute']
function LoadingSection({ section }) {
  const panel = useRef(null)
  useEffect(() => {
    if (panel.current && !restoringPosition()) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])
  useLayoutEffect(() => {
    const view = panel.current.parentElement
    return () => (view.dataset.waited = '')
  }, [])
  return (
    <div ref={panel} className="workspace-wait" data-view={section}>
      <strong>{pages[section].label}</strong>
      <Loading fill={shortPages.includes(section) ? undefined : 'space'} />
    </div>
  )
}

function DeskView({ section, hash, query, site, profile, graph, components }) {
  // Restore anchors after the selected view has actually mounted.
  useSectionFocus(section, hash)
  useReadingMarks(section)
  const { data } = query
  const { default: TaskStatus, Library, Research, Community, Records } = components
  switch (section) {
    case 'top':
      return <Landing query={query} profile={profile} site={site} hash={hash} />
    case 'status':
      return <TaskStatus hash={hash} overview={data} />
    case 'groups':
      return <PublicGroups site={site} />
    case 'lemmas':
      return <Research profile={profile} query={query} map={graph} />
    case 'library':
      return <Library hash={hash} overview={data} />
    case 'updates':
      return <RecentUpdates />
    case 'research-story':
      return <About />
    case 'community':
      return <Community desk={data?.desk} failed={query.isError} waiting={query.isPending} />
    case 'records':
      return <Records latest={data?.results[0]} />
    case 'join':
      return <Start data={data} site={site.data} profile={profile} />
    case 'contribute':
      return <Submit />
  }
  if (!site.data)
    return site.isError ? (
      <Failure query={site} />
    ) : (
      <Loading fill={section === 'partners' ? 'space' : undefined} />
    )
  if (section === 'partners')
    return (
      <div className="partner-page">
        <div className="workspace-title">
          <h1>{pages.partners.label}</h1>
        </div>
        {site.data.walls.length ? (
          site.data.walls.map((wall) => <Wall key={wall.id} wall={wall} expanded />)
        ) : (
          <p>{tr('暂未公布合作伙伴。', 'No partners listed yet.')}</p>
        )}
      </div>
    )
}

function FriendLinks() {
  return (
    <nav className="shell friend-links" aria-labelledby="friend-links-title">
      <h2 id="friend-links-title">{tr('友情链接', 'Friends')}</h2>
      <a href="https://prove2.me/" target="_blank" rel="noopener noreferrer">
        <img src={proveLogo} width="36" height="36" alt="" loading="lazy" />
        Prove2Me <ArrowUpRight size={16} aria-hidden />
      </a>
      <a href="https://www.producthunt.com/products/jiayu-atlas" target="_blank" rel="noopener noreferrer">
        <img src={atlasLogo} width="36" height="36" alt="" loading="lazy" />
        Jiayu Atlas <ArrowUpRight size={16} aria-hidden />
      </a>
      <a href="https://lean4human.org/" target="_blank" rel="noopener noreferrer">
        <img src={lean4humanLogo} width="36" height="36" alt="" loading="lazy" />
        Lean4Human <ArrowUpRight size={16} aria-hidden />
      </a>
      <a href="https://shoal.club/" target="_blank" rel="noopener noreferrer">
        <img src={shoalLogo} width="36" height="36" alt="" loading="lazy" />
        Shoal AI <ArrowUpRight size={16} aria-hidden />
      </a>
    </nav>
  )
}

function FooterLinks() {
  return (
    <>
      <a href="#groups">{pages.groups.label}</a>
      <a href={pages.versions.href}>{pages.versions.label}</a>
      <button type="button" onClick={backToTop}>
        {tr('回到顶部', 'Top')} <span aria-hidden>↑</span>
      </button>
    </>
  )
}

// A new section settles in once, in the direction the reader moved. What
// loads or changes afterwards appears in place.
function View({ section, children }) {
  const view = useRef(null)
  const [entry, setEntry] = useState(
    () => section !== 'top' && (document.documentElement.dataset.deskShift || 'open'),
  )
  useEffect(() => {
    if (!entry) return
    let timer
    const finish = () => {
      const moving = view.current.getAnimations?.({ subtree: true })
      if (moving?.some((animation) => animation.animationName === 'settle-in')) wait(200)
      else setEntry(false)
    }
    const wait = (time) => (timer = setTimeout(finish, time))
    wait(1200)
    return () => clearTimeout(timer)
  }, [entry])
  return (
    <div ref={view} className="workspace-view" data-entry={entry || undefined}>
      {children}
    </div>
  )
}

// Keep the same live counters mounted through every navigation. Presence
// binds once to these four slots and runs one shared refresh per tab.
const WorkspaceEnd = memo(function WorkspaceEnd({ home, site }) {
  const groups = site?.groups ?? []
  return (
    <>
      <div
        className={home ? 'shell home-community' : 'shell workspace-foot'}
        data-doors={home ? groups.length : undefined}
      >
        <Presence />
        {home ? (
          groups.map((group) => <CommunityEntrance key={group.kind} group={group} inline />)
        ) : (
          <FooterLinks />
        )}
      </div>
      {home && (
        <>
          {site?.walls?.map((wall) => (
            <Wall key={wall.id} wall={wall} />
          ))}
          <FriendLinks />
          <div className="shell workspace-foot home-foot">
            <a href="#partners">{pages.partners.label}</a>
            <FooterLinks />
          </div>
        </>
      )}
    </>
  )
})

export default function Workspace({ site, desk }) {
  const profile = useDeskProfile(desk.data)
  const graph = useRef(null)
  const url = new URL(useLocation())
  const hash = url.hash
  const section = deskSection(hash, url.search, site.data?.walls)
  const Section = sections[section] ?? Inline
  const query = useOverview(
    ['top', 'lemmas', 'library', 'status', 'records', 'community', 'join'].includes(section),
  )
  const { data } = query
  useEffect(() => {
    initDesktopChrome(() => graph.current?.clearFocus())
    initClickTracker()
    import('../js/presence.js')
    const kinds = ['pointerover', 'focusin']
    for (const kind of kinds) document.addEventListener(kind, prepare, { passive: true })
    return () => {
      for (const kind of kinds) document.removeEventListener(kind, prepare)
    }
  }, [])
  useEffect(prepareAll, [])
  useEffect(() => {
    document.documentElement.classList.toggle('is-live', data?.desk?.active > 0)
  }, [data?.desk?.active])
  useTitle(
    section === 'top'
      ? tr('数千Agent合作攀登证明强哥德巴赫猜想', 'Goldbach’s Conjecture')
      : pages[section].label + tr(' · 哥德巴赫研究台', ' · Goldbach Research'),
    profile.question ||
      tr(
        '每个大于 2 的偶数，是否都可以拆成两个素数的和吗？',
        'Is every even > 2 a sum of two primes?',
      ),
  )
  return (
    <>
      <Navigation desk section={section} />
      <main
        id="main"
        tabIndex={-1}
        className="shell workspace-main"
        data-section={section}
        data-attempts={data?.counts.attempts}
      >
        <View key={section} section={section}>
          {section !== 'top' &&
            !['library', 'status', 'research-story', 'join', 'contribute', 'groups', 'partners'].includes(
              section,
            ) && <h1 className="sr-only">{pages[section].label}</h1>}
          <ModuleBoundary version={data} retry={query.refetch}>
            <Section fallback={<LoadingSection section={section} />}>
              {(components) => (
                <DeskView
                  components={components}
                  section={section}
                  hash={hash}
                  site={site}
                  profile={profile}
                  query={query}
                  graph={graph}
                />
              )}
            </Section>
          </ModuleBoundary>
          {query.isError &&
            ['top', 'community', 'library', 'records', 'lemmas', 'status'].includes(section) && (
              <Failure query={query} text={data ? strings.stale : strings.failure} />
            )}
          {desk.isError && desk.data && <Failure query={desk} text={strings.stale} />}
        </View>
      </main>
      {section === 'top' && <ResearchLinks />}
      <WorkspaceEnd home={section === 'top'} site={site.data} />
      <Credits
        credit={<CreditsLine credits={site.data?.credits} footer />}
        filing={
          site.data?.filing && (
            <div className="footer-filing">
              <a href="https://beian.miit.gov.cn/">{site.data.filing}</a>
            </div>
          )
        }
      />
    </>
  )
}
