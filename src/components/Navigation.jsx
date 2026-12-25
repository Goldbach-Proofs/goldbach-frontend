import { TeamWordmark } from './TeamWordmark'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Globe, Moon, Sun } from '../content/Icons'
import { lang, tr } from '../js/config.mjs'
import { languageLink, route } from '../js/routes.mjs'
import { WorkspaceNavigation } from '../features/desks/WorkspaceNavigation'
import { effectsLevel } from '../js/effects.mjs'
import { RepositoryLink } from './RepositoryLink'
import { Account } from './WebContent'

const key = 'goldbach-theme'
const modes = ['system', 'light', 'dark']
const labels = tr(['跟随系统', '浅色', '深色'], ['System', 'Light', 'Dark'])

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
    // Keep OS changes, same-colour mode changes and settings instantaneous.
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
  if (route.page !== 'settings') {
    return <WorkspaceNavigation {...props} theme={<ThemeToggle reveal />} />
  }
  return <SettingsNavigation />
}

function SettingsNavigation() {
  const other = tr('en', 'zh')
  const [href, setHref] = useState(location.href)
  useEffect(() => {
    const sync = () => setHref(location.href)
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  return (
    <>
      <a className="skip" href="#main">
        {tr('跳到正文', 'Skip to content')}
      </a>
      <header className="masthead">
        <div className="shell masthead-inner">
          <a href={'/?lang=' + lang} className="brand">
            <span className="wordmark" aria-hidden="true">
              p + q ?
            </span>
            <span className="header-title">
              <TeamWordmark />
            </span>
          </a>
          <div className="masthead-actions">
            <a
              className="locale util-ghost"
              lang={other}
              href={languageLink(href, other)}
              aria-label={tr('改用英文', 'Switch to Chinese')}
            >
              <Globe />
              {tr('English', '简体中文')}
            </a>
            <ThemeToggle />
            <RepositoryLink />
            <span className="masthead-sep" aria-hidden="true" />
            <Account />
          </div>
        </div>
      </header>
    </>
  )
}
