import { TeamWordmark } from './TeamWordmark'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Github, Globe, Moon, Sun } from '../content/Icons'
import { lang, repository, topic, tr } from '../js/config.mjs'
import { languageLink, route } from '../js/routes.mjs'
import { WorkspaceNavigation } from '../features/desks/WorkspaceNavigation'
import { effectsLevel } from '../js/effects.mjs'
import { EffectsControl } from './EffectsControl'
import { Account } from './WebContent'
import { Formula } from './Common'

const key = 'goldbach-theme'
const modes = ['system', 'light', 'dark']
const labels = tr(['跟随系统', '浅色', '深色'], ['System', 'Light', 'Dark'])
// The optional 14rem wordmark has space for about two short lines.
const wordmarkLimit = 40

function readMode() {
  try {
    return Math.max(0, modes.indexOf(localStorage.getItem(key)))
  } catch {
    return 0
  }
}

function ThemeToggle({ reveal = false }) {
  const [mode, setMode] = useState(readMode)
  const next = (mode + 1) % modes.length
  const description = tr(
    '当前主题为' + labels[mode] + '，切换到' + labels[next],
    'Color theme is ' + labels[mode] + '. Switch to ' + labels[next] + '.',
  )
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const sync = () => {
      const dark = mode === 2 || (mode === 0 && media.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]').content = dark ? '#121b16' : '#f6f4ef'
    }
    const storage = () => setMode(readMode())
    sync()
    media.addEventListener('change', sync)
    window.addEventListener('storage', storage)
    return () => {
      media.removeEventListener('change', sync)
      window.removeEventListener('storage', storage)
    }
  }, [mode])
  function toggle(event) {
    try {
      if (next === 0) localStorage.removeItem(key)
      else localStorage.setItem(key, modes[next])
    } catch {}
    // Manual theme changes on the main site expand from the actual switch.
    // Keep OS changes, same-colour mode changes and other desks instantaneous.
    const root = document.documentElement
    const dark = next === 2 || (next === 0 && matchMedia('(prefers-color-scheme: dark)').matches)
    if (
      !reveal ||
      !document.startViewTransition ||
      root.hasAttribute('data-theme-reveal') ||
      root.hasAttribute('data-desk-shift') ||
      dark === (root.dataset.theme === 'dark') ||
      effectsLevel() !== 'high' ||
      document.querySelector('.prelude[data-still="true"]')
    ) {
      setMode(next)
      return
    }
    const box = event.currentTarget.getBoundingClientRect()
    const x = box.left + box.width / 2,
      y = box.top + box.height / 2
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    root.style.setProperty('--theme-origin', `${x}px ${y}px`)
    root.style.setProperty('--theme-radius', `${Math.ceil(radius)}px`)
    root.setAttribute('data-theme-reveal', '')
    function clear() {
      root.removeAttribute('data-theme-reveal')
      root.style.removeProperty('--theme-origin')
      root.style.removeProperty('--theme-radius')
    }
    const transition = document.startViewTransition(() => flushSync(() => setMode(next)))
    transition.ready.catch(() => {})
    transition.finished.then(clear, clear)
  }
  return (
    <button
      type="button"
      className="theme-toggle util-icon"
      data-theme-toggle=""
      title={description}
      aria-label={description}
      onClick={toggle}
    >
      <Sun />
      <Moon />
      <span data-theme-label="">{labels[mode]}</span>
    </button>
  )
}

export function Navigation(props) {
  if (!topic && route.page !== 'settings') {
    return <WorkspaceNavigation {...props} theme={<ThemeToggle reveal />} />
  }
  return <ScopedNavigation {...props} />
}

function ScopedNavigation({ desk, title, formula, showcase = false }) {
  const [open, setOpen] = useState(false)
  const deskName = topic ? title : undefined
  const other = tr('en', 'zh')
  const [href, setHref] = useState(location.href)
  useEffect(() => {
    const sync = () => setHref(location.href)
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    if (!open) return
    const close = (event) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setOpen(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open])
  return (
    <>
      <a className="skip" href="#main">
        {tr('跳到正文', 'Skip to content')}
      </a>
      <header className="masthead">
        <div className={'shell ' + (showcase ? 'showcase-nav' : 'masthead-inner')}>
          <a href={desk ? '#top' : '/?lang=' + lang} className="brand">
            {deskName && formula && formula.length <= wordmarkLimit && (
              <Formula whole className="wordmark" aria-hidden="true">
                {formula}
              </Formula>
            )}
            {!deskName && (
              <span className="wordmark" aria-hidden="true">
                p + q ?
              </span>
            )}
            <span className="header-title" title={deskName}>
              {deskName || <TeamWordmark />}
            </span>
          </a>
          {desk && (
            <nav
              className={'navigation' + (open ? ' expanded' : '')}
              id="site-nav"
              aria-label={tr('页面导航', 'Sections')}
              onClick={() => setOpen(false)}
            >
              <a href={'/?view=papers&lang=' + lang}>{tr('科研成果', 'Research Results')}</a>
              {topic && <a href="#roadmap">{tr('研究路线', 'Programs')}</a>}
              {/* Some gateways still serve a legacy landing page at /ratings/. */}
              <a href={'/?view=ratings&lang=' + lang}>{tr('题目评价', 'Ratings')}</a>
              <a href={'/problems/?lang=' + lang}>{tr('更多猜想', 'More problems')}</a>
              <a href={'/community/?lang=' + lang}>{tr('创意工坊', 'Creative Workshop')}</a>
              <a href="https://ci.goldbach.tech/monitor/?tab=worker">{tr('实时判题', 'Live judging')}</a>
            </nav>
          )}
          <div className="masthead-actions">
            {desk && (
              <>
                <button
                  type="button"
                  className="menu-toggle"
                  aria-expanded={open}
                  aria-controls="site-nav"
                  onClick={() => setOpen(!open)}
                >
                  {tr('菜单', 'Menu')}
                </button>
                <a
                  className="mcp-link"
                  href="https://ai4s.dwknowledge.cloud/"
                  aria-label={tr('打开 AI4S MCP 接入页', 'Open the AI4S MCP setup page')}
                >
                  MCP
                </a>
              </>
            )}
            <a
              className="locale util-ghost"
              lang={other}
              href={languageLink(href, other)}
              aria-label={tr('改用英文', 'Switch to Chinese')}
            >
              <Globe />
              {tr('English', '简体中文')}
            </a>
            {desk && (
              <a
                className="repository-link util-icon"
                href={repository}
                aria-label={tr('GitHub 仓库', 'GitHub repository')}
                title="GitHub"
              >
                <Github />
              </a>
            )}
            <ThemeToggle />
            <EffectsControl />
            {!showcase && (
              <>
                <span className="masthead-sep" aria-hidden="true" />
                <Account />
              </>
            )}
          </div>
        </div>
      </header>
    </>
  )
}
