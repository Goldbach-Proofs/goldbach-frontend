import { TeamWordmark } from '../../components/TeamWordmark'
import { memo, useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react'
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  ChartNoAxesColumn,
  Compass,
  Grid2X2,
  Menu,
  Orbit,
  Search,
  X,
  Globe,
  UsersRound,
} from 'lucide-react'
import { RepositoryLink } from '../../components/RepositoryLink'
import { Account } from '../../components/WebContent'
import { ZhihuScience } from '../../components/ZhihuScience'
import { lang, tr } from '../../js/config.mjs'
import { deskPath, languageLink, route } from '../../js/routes.mjs'
import { openDialog } from '../../js/origin.mjs'
import { groupOf, groups, libraryHash, libraryParams, navigation, primary } from './workspace.mjs'
import { useLocation } from './location'
import { motionEnabled, useExitValue } from './feedback'
import { useMovingLine } from './useMovingLine'
import { Finder } from './Finder'
import '../../css/workspace.css'
import '../../css/entry.css'
import '../../css/motion.css'
import '../../css/transitions.css'
import '../../css/interactions.css'
import '../../css/pages.css'

const inDesk = route.page === 'desk' && !route.topic
const sitePages = navigation(lang, inDesk)
// Nested desks share the site links, but have their own research anchors and task API.
function topicNavigation(profile) {
  const pages = { ...sitePages }
  for (const id of ['lemmas', 'join', 'contribute', 'community', 'records', 'donations']) {
    pages[id] = { ...pages[id], href: '#' + id }
  }
  if (profile.features.rankings) {
    pages['site-rankings'] = { ...pages['site-rankings'], href: '#site-rankings' }
    pages.rankings = {
      ...pages.rankings,
      href: '#rankings',
      hint: tr('查看本台贡献和积分', 'See points on this desk'),
    }
  }
  pages.library = { ...pages.library, href: '?lang=' + lang + '#lemma-search' }
  pages.roadmap = {
    id: 'roadmap',
    href: '#roadmap',
    label: tr('研究路线', 'Research roadmap'),
    hint: tr('按子命题领取本台任务', 'Choose a task on this desk'),
    terms: '研究路线 子命题 research roadmap programs',
  }
  if (route.page === 'project') {
    const regular = deskPath(route.topic) + '?lang=' + lang
    for (const id of ['library', 'records', 'lemmas', 'roadmap']) {
      pages[id] = { ...pages[id], href: regular + (id === 'library' ? '#lemma-search' : '#' + id) }
    }
  }
  return pages
}
const labels = {
  lemmas: tr('研究台', 'Research'),
  updates: tr('近期进展', 'Updates'),
  rankings: tr('贡献与支持', 'Contributions'),
  workshop: tr('创意工坊', 'Workshop'),
  more: tr('全部功能', 'Explore'),
  join: sitePages.join.label,
}
function Destination({ id, active, label, to, guide = false, children, page = sitePages[id] }) {
  const target = to || page.href
  return (
    <a
      href={target}
      target={id === 'ci' ? '_blank' : undefined}
      rel={id === 'ci' ? 'noopener noreferrer' : undefined}
      aria-label={guide ? page.label : undefined}
      title={page.hint}
      aria-current={id === active ? 'page' : undefined}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
        if (!route.topic && location.hash === target) {
          event.preventDefault()
          if (target === '#top') window.dispatchEvent(new Event('goldbach:revisit'))
          else if (['#rankings', '#site-rankings', '#donations'].includes(target)) {
            const board = document.getElementById(target.slice(1))
            board?.querySelector('.home-board-toggle[aria-expanded="false"]')?.click()
            board?.scrollIntoView({ behavior: 'instant', block: 'start' })
          } else window.scrollTo({ top: 0, behavior: 'instant' })
        }
      }}
    >
      {guide ? (
        <span>
          <strong>{page.label}</strong>
          <small>{page.hint}</small>
        </span>
      ) : (
        label || page.label
      )}
      {children}
    </a>
  )
}

// A repeated library click returns to the list header without losing filters.
// The map tab always zooms out to the overview from a selected route.
function rememberedLink(id, current, recent) {
  return id === 'lemmas' && current === 'lemmas' ? undefined : recent[id]
}

function Locale({ href }) {
  return (
    <a
      className="locale util-ghost"
      lang={tr('en', 'zh')}
      href={languageLink(href, tr('en', 'zh'))}
      aria-label={tr('改用英文', 'Switch to Chinese')}
      title={tr('English', '简体中文')}
    >
      <Globe size={16} aria-hidden />
      {tr('EN', '中文')}
    </a>
  )
}

const Directory = memo(function Directory({ current, href, showcase, recent, pages }) {
  const sections = [
    ['join', UsersRound, tr('从这里开始', 'Getting started')],
    ['lemmas', Orbit, labels.lemmas],
    ['updates', BookOpen, tr('研究进展', 'Progress')],
    ['rankings', ChartNoAxesColumn, labels.rankings],
    ['more', Compass, tr('平台与工具', 'Platforms & tools')],
  ]
  return (
    <div className="workspace-directory">
      <div className="workspace-directory-top">
        {primary.map((id) => (
          <Destination key={id} id={id} label={labels[id]} active={current}>
            {id === 'ci' && <ArrowUpRight size={14} aria-hidden />}
          </Destination>
        ))}
        <span className="directory-utility">
          <Locale href={href} />
          {!showcase && <Account />}
        </span>
      </div>
      <div className="workspace-directory-groups">
        {sections.map(([key, Icon, heading]) => (
          <section key={key}>
            <h3>
              <Icon size={17} aria-hidden />
              {heading}
            </h3>
            {key === 'lemmas' && pages.roadmap && <Destination id="roadmap" page={pages.roadmap} guide />}
            {groups[key]
              .filter((id) => !primary.includes(id))
              .map((id) => (
                <Destination
                  key={id}
                  id={id}
                  page={pages[id]}
                  active={current}
                  guide
                  to={rememberedLink(id, current, recent)}
                >
                  {pages[id].href.startsWith('https:') && <ArrowUpRight size={14} aria-hidden />}
                </Destination>
              ))}
          </section>
        ))}
      </div>
    </div>
  )
})

export function WorkspaceNavigation({ section, theme, showcase, topicDesk }) {
  const href = useLocation()
  const pages = useMemo(() => (topicDesk ? topicNavigation(topicDesk) : sitePages), [topicDesk])
  const current =
    section ?? (route.topic ? 'directory' : route.page === 'community' ? 'workshop' : route.page)
  const active = groupOf(current)
  const tabs = groups[active]
  const dialog = useRef(null)
  const [panel, setPanel] = useState('')
  const [searchSession, nextSearch] = useState(0)
  const menu = panel === 'menu'
  const visiblePanel = useExitValue(panel)
  const showMenu = visiblePanel === 'menu'
  const previousPanel = useRef(null)
  const panelAnimation = useRef(null)
  const primaryActive = primary.includes(current) ? current : 'more'
  const primaryLine = useMovingLine(primaryActive + '-' + menu)
  const secondaryLine = useMovingLine(current, tabs)
  // Remember only this tab's research context. Never persist searches or
  // reopen a detail dialog when the reader just wants the list.
  const [recent, setRecent] = useState({})
  useEffect(() => {
    if (!inDesk) return
    // Read the section and parameters from the same navigation snapshot.
    const hash = new URL(href).hash
    if (hash === '#library' || hash.startsWith('#library?')) {
      const library = libraryHash({ ...libraryParams(hash), lemma: null })
      setRecent((previous) => (previous.library === library ? previous : { ...previous, library }))
    } else if (hash === '#lemmas' || hash.startsWith('#route=')) {
      setRecent((previous) => (previous.lemmas === hash ? previous : { ...previous, lemmas: hash }))
    }
  }, [href])
  function close() {
    panelAnimation.current?.cancel()
    previousPanel.current = null
    dialog.current?.close()
    setPanel('')
  }

  function showSearch() {
    // The previous Finder can still be visible in its short exit transition.
    // A fresh opening gets fresh input without repeating the previous lookup.
    nextSearch((n) => n + 1)
    setPanel('search')
  }
  function findFromMenu() {
    previousPanel.current = dialog.current.getBoundingClientRect()
    showSearch()
  }
  useEffect(() => {
    function shortcut(event) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.key.toLowerCase() !== 'k' ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (document.querySelector('dialog[open]') && !dialog.current?.open) return
      event.preventDefault()
      if (dialog.current?.open && dialog.current.classList.contains('is-menu')) findFromMenu()
      else if (dialog.current?.open) close()
      else showSearch()
    }
    document.addEventListener('keydown', shortcut)
    window.addEventListener('hashchange', close)
    return () => {
      document.removeEventListener('keydown', shortcut)
      window.removeEventListener('hashchange', close)
    }
  }, [])
  useLayoutEffect(() => {
    if (!panel) return
    const el = dialog.current
    if (!el.open) openDialog(el, document.querySelector('.find-trigger'))
    el.scrollTop = 0
    el.querySelector('input')?.focus({ preventScroll: true })
    // The same native dialog keeps its backdrop and focus trap. Match its
    // previous outline while the new input is already usable.
    const from = previousPanel.current
    previousPanel.current = null
    if (from && motionEnabled()) {
      const to = el.getBoundingClientRect()
      const size = (box) => ({
        width: box.width + 'px',
        height: box.height + 'px',
        marginTop: box.top + 'px',
      })
      panelAnimation.current = el.animate([size(from), size(to)], {
        duration: 216,
        easing: 'cubic-bezier(.2,.75,.24,1)',
      })
    }
    return () => panelAnimation.current?.cancel()
  }, [panel])
  const link = (id) => (
    <Destination key={id} id={id} label={labels[id]} active={primaryActive}>
      {id === 'ci' && <ArrowUpRight size={14} aria-hidden />}
    </Destination>
  )
  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          const main = document.getElementById('main')
          if (!main) return
          main.tabIndex = -1
          main.focus({ preventScroll: true })
          main.scrollIntoView({ behavior: 'instant' })
        }}
      >
        {tr('跳到正文', 'Skip to content')}
      </a>
      <header className="masthead workspace-head">
        <div className="shell workspace-bar">
          <div className="workspace-identity">
            <a className="brand" href={pages.top.href}>
              <span className="wordmark" aria-hidden="true">
                p + q ?
              </span>
              <span className="header-title">
                <TeamWordmark />
              </span>
            </a>
            <a
              className="co-brand"
              href="https://www.zhihu.com/org/zhi-hu-ke-xue"
              target="_blank"
              rel="noopener"
              title={tr('联合发起：知乎科学', 'Co-initiated by Zhihu Science')}
              data-partner-id="zhihu"
              data-placement-id="masthead"
              data-destination-id="science"
            >
              <ZhihuScience />
            </a>
          </div>
          <nav
            ref={primaryLine}
            className="workspace-primary"
            id="site-nav"
            aria-label={tr('主导航', 'Main navigation')}
          >
            {primary.map(link)}
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={menu}
              aria-controls="site-panel"
              onClick={() => setPanel('menu')}
              className={primaryActive === 'more' ? 'is-current' : ''}
            >
              <Grid2X2 size={15} aria-hidden /> {labels.more}
            </button>
          </nav>
          <div className="masthead-actions workspace-actions">
            <button
              className="find-trigger"
              type="button"
              aria-haspopup="dialog"
              aria-controls="site-panel"
              aria-keyshortcuts="Control+k Meta+k"
              aria-expanded={panel === 'search'}
              title={tr('搜索引理与页面', 'Search lemmas and pages')}
              aria-label={tr('搜索引理与页面', 'Search lemmas and pages')}
              onClick={() => showSearch()}
            >
              <Search size={17} aria-hidden />
              <kbd>Ctrl K</kbd>
            </button>
            <a
              className="watch-link"
              href={pages.status.href}
              title={pages.status.hint}
              aria-label={tr('查状态', 'Status')}
              aria-current={current === 'status' ? 'page' : undefined}
            >
              <Activity size={16} aria-hidden />
              <span>{tr('查状态', 'Status')}</span>
            </a>
            <Locale href={href} />
            {theme}
            <RepositoryLink />
            {!showcase && <Account />}
            <button
              type="button"
              className="workspace-menu"
              title={labels.more}
              aria-label={labels.more}
              aria-expanded={menu}
              aria-controls="site-panel"
              aria-haspopup="dialog"
              onClick={() => setPanel('menu')}
            >
              <Menu size={21} aria-hidden />
              <span>{labels.more}</span>
            </button>
          </div>
        </div>
      </header>
      <dialog
        className={'workspace-panel ' + (showMenu ? 'is-menu' : 'is-finder')}
        id="site-panel"
        inert={!panel}
        onCancel={(e) => {
          e.preventDefault()
          close()
        }}
        aria-labelledby="panel-title"
        ref={dialog}
        onClose={(e) => {
          if (!e.currentTarget.open) setPanel('')
        }}
        onClick={(e) => {
          const link = e.target.closest('a[href]')
          if (link && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
            close()
            // Reopening the same target from search doesn't fire hashchange.
            if (link.getAttribute('role') === 'option' && link.getAttribute('href') === location.hash) {
              document
                .getElementById(link.hash.slice(1))
                ?.querySelector('.home-board-toggle[aria-expanded="false"]')
                ?.click()
            }
            // A same-pane result won't remount the main region to focus it.
            if (link.getAttribute('href').startsWith('#') && link.target !== '_blank')
              document.getElementById('main')?.focus({ preventScroll: true })
          } else if (e.target === dialog.current) {
            const b = e.currentTarget.getBoundingClientRect()
            if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
              close()
          }
        }}
      >
        {visiblePanel && (
          <>
            <div className="workspace-panel-bar">
              <h2 id="panel-title">
                {showMenu ? tr('全部功能', 'Explore Goldbach') : tr('快速查找', 'Quick search')}
              </h2>
              {showMenu && (
                <button type="button" className="switch-find" onClick={findFromMenu}>
                  <Search size={16} aria-hidden />
                  {tr('搜索', 'Search')}
                </button>
              )}
              <button
                className="workspace-close"
                aria-label={tr('关闭', 'Close')}
                type="button"
                onClick={close}
              >
                <X size={20} aria-hidden />
              </button>
            </div>
            {showMenu ? (
              <Directory current={current} href={href} showcase={showcase} recent={recent} pages={pages} />
            ) : (
              <Finder
                key={searchSession}
                activePanel={!!panel}
                pages={pages}
                root={inDesk ? '' : '/?lang=' + lang}
                pageOnly={route.topic && !topicDesk}
              />
            )}
          </>
        )}
      </dialog>
      {tabs && active !== 'more' && (
        <nav className="workspace-tabs" aria-label={labels[active]}>
          <div ref={secondaryLine} className="shell">
            {tabs.map((id) => (
              <Destination key={id} id={id} active={current} to={rememberedLink(id, current, recent)} />
            ))}
          </div>
        </nav>
      )}
    </>
  )
}
