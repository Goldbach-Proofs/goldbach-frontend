import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CornerDownLeft, FileText, Search } from 'lucide-react'
import { lang, topic, tr } from '../../js/config.mjs'
import { taskHref } from '../../js/dom.mjs'
import { gapStatus } from '../../js/tasks.mjs'
import { localize } from '../../js/overview.mjs'
import { useDebounced, useTaskPage } from '../../hooks'
import { useGrowth } from './feedback'
import { libraryHash } from './workspace.mjs'

function choices(pages, root, pageOnly, term, gaps) {
  const lower = term.toLowerCase()
  const views = term
    ? Object.values(pages)
        .filter((page) => page.terms.includes(lower))
        .slice(0, 4)
    : ['library', 'lemmas', 'status', 'join', 'groups', 'records'].map((key) => pages[key])
  const entries = views.map((view) => ({ ...view, sub: view.hint }))
  if (term) {
    for (const item of gaps?.slice(0, 6) ?? []) {
      entries.push({
        id: item.id,
        label: localize(item.plain_statement, lang) || item.id,
        sub: item.id,
        status: gapStatus(item).label,
        task: true,
        href: topic ? taskHref(item.id) : root + libraryHash({ q: term, lemma: item.id }),
      })
    }
    entries.push({
      id: 'all',
      label: tr('在引理库搜索', 'Search the library') + ' “' + term + '”',
      href:
        topic && !pageOnly
          ? '?' + new URLSearchParams({ lang, q: term }) + '#lemma-search'
          : root + libraryHash({ q: term }),
      sub: tr('全部结果', 'All results'),
    })
  }
  return entries
}

// Cursor movement only changes the selection on the links, never their content.
const Choice = memo(function Choice({ row }) {
  return (
    <>
      {row.task ? <FileText size={17} aria-hidden /> : <ArrowRight size={17} aria-hidden />}
      <div>
        <strong>{row.label}</strong>
        {row.task && <code>{row.sub}</code>}
      </div>
      {row.task ? (
        <small className="result-status">
          {row.status} <CornerDownLeft size={15} aria-hidden />
        </small>
      ) : (
        <small>{row.sub}</small>
      )}
    </>
  )
})

export const Finder = memo(function Finder({ pages, root, activePanel = true, pageOnly = false }) {
  const [input, setInput] = useState('')
  const [cursor, setCursor] = useState(0)
  const list = useRef(null)
  const term = input.trim()
  const q = useDebounced(term, 260)
  const lookup = useTaskPage(
    { q, state: 'all', page: 1 },
    !pageOnly && activePanel && Boolean(q) && q === term,
  )
  const searching = !pageOnly && term && (q !== term || lookup.isPending)
  const gaps = term && !pageOnly && !searching ? lookup.data?.gaps : undefined
  const entries = useMemo(
    () => choices(pages, root, pageOnly, term, gaps),
    [pages, root, pageOnly, term, gaps],
  )
  useGrowth(list, entries.map((row) => (row.task ? 'task' : 'page')).join())
  const active = Math.min(cursor, entries.length - 1)
  useLayoutEffect(() => {
    const body = list.current
    const current = body.children[active]
    if (!activePanel || !current) return
    current.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    const place = () => {
      if (!current.isConnected) return
      const height = current.offsetHeight
      if (!height) return
      body.style.setProperty('--choice-y', current.offsetTop + 'px')
      body.style.setProperty('--choice-h', height + 'px')
      body.toggleAttribute('data-tracked', true)
    }
    place()
    const watcher = new ResizeObserver(place)
    watcher.observe(current)
    watcher.observe(body)
    return () => watcher.disconnect()
  }, [active, activePanel, entries[active]?.href])
  function onKey(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setCursor((active + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      list.current?.children[active]?.click()
    }
  }
  return (
    <div className="finder">
      <label className="finder-input">
        <Search size={21} aria-hidden />
        <input
          type="text"
          maxLength={500}
          role="combobox"
          aria-controls="find-results"
          aria-expanded={activePanel}
          aria-autocomplete="list"
          aria-activedescendant={'choice-' + active}
          autoComplete="off"
          spellCheck="false"
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            setCursor(0)
          }}
          onKeyDown={onKey}
          aria-label={tr('查找引理或页面', 'Find a lemma or page')}
          placeholder={tr('输入题号、关键词或页面名称', 'Enter an ID, keyword or page')}
        />
      </label>
      <div className="finder-label" role="status" aria-busy={!!searching}>
        {!term || pageOnly
          ? tr('常用入口', 'Shortcuts')
          : searching
            ? tr('正在查找引理…', 'Searching…')
            : lookup.isError
              ? tr('暂时无法查题，仍可跳转页面', 'Lemma search is unavailable. Page links still work.')
              : lookup.data.total
                ? tr('匹配引理', 'Matching lemmas') + ' · ' + lookup.data.total
                : tr('未找到匹配引理', 'No matching lemmas')}
      </div>
      <div
        className="finder-choices"
        id="find-results"
        ref={list}
        role="listbox"
        aria-label={tr('查找结果', 'Results')}
      >
        {entries.map((row, i) => (
          <a
            key={row.href}
            id={'choice-' + i}
            href={row.href}
            tabIndex={-1}
            role="option"
            aria-selected={active === i}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse' && i !== active) setCursor(i)
            }}
          >
            <Choice row={row} />
          </a>
        ))}
      </div>
      <div className="finder-footer">
        <span>↑ ↓　{tr('选择', 'Select')}</span>
        <span>↵　{tr('打开', 'Open')}</span>
        <span>Esc　{tr('关闭', 'Close')}</span>
      </div>
    </div>
  )
})
