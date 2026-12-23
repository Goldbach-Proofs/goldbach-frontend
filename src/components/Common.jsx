import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { tr, strings, topic } from '../js/config.mjs'
import { loadRunDiagnostic } from '../js/api.mjs'
import { renderMathIn } from '../js/latex.mjs'
import { useExitValue, useGrowth, markReturn } from '../features/desks/feedback'
import { openDialog } from '../js/origin.mjs'
import { runHref } from '../js/dom.mjs'

export function Failure({ query, text = strings.failure }) {
  return (
    <div className="load-error" role="status">
      {text}
      {query && (
        <button type="button" onClick={() => query.refetch()} disabled={query.isFetching}>
          {tr('重试', 'Retry')}
        </button>
      )}
    </div>
  )
}

// fill reserves a full screen for long content, so its arrival does not push
// the pager and footer out of view: "rows" for lists, "space" for the rest.
export function Loading({ fill }) {
  return (
    <p className={'empty-state is-loading' + (fill ? ' loading-' + fill : '')} role="status">
      {tr('正在载入…', 'Loading…')}
    </p>
  )
}

// Keep KaTeX mutations inside a leaf, separate from React-owned children.
export function Formula({ as: Tag = 'span', children = '', whole = false, inline = true, ...props }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    ref.current.textContent = children
    renderMathIn(ref.current, { wholeFormula: whole, inlineOnly: inline })
  }, [children, whole, inline])
  return <Tag ref={ref} {...props} />
}

function RunDiagnostic({ run, active, onClose }) {
  const ref = useRef(null)
  const titleId = useId()
  const query = useQuery({
    enabled: active,
    queryKey: ['run-diagnostic', topic, run.run_id, run.run_attempt, run.lemma_id],
    queryFn: ({ signal }) => loadRunDiagnostic(run, signal),
    initialData: typeof run.diagnostic === 'string' ? run.diagnostic.trim() || undefined : undefined,
    staleTime: Infinity,
    retry: false,
  })
  useLayoutEffect(() => {
    if (!active || ref.current.open) return
    openDialog(ref.current)
  }, [active])
  useGrowth(ref, active ? query.status : null)

  return createPortal(
    <dialog
      ref={ref}
      className="rankings-dialog run-diagnostic"
      aria-labelledby={titleId}
      onClose={(e) => {
        if (!e.currentTarget.open) onClose()
      }}
    >
      <div className="rankings-dialog-heading">
        <h2 id={titleId}>{tr('拒绝原因', 'Rejection reason')}</h2>
        <form method="dialog">
          <button type="submit">{tr('关闭', 'Close')}</button>
        </form>
      </div>
      <code className="log-id">{run.lemma_id}</code>
      <p className="log-note">
        {run.run_attempt != null && `${strings.attempt} ${run.run_attempt} · `}#{run.run_id}
      </p>
      {query.isError ? (
        <Failure query={query} text={tr('无法加载拒绝原因。', 'Could not load the rejection reason.')} />
      ) : query.isPending ? (
        <Loading />
      ) : query.data ? (
        <pre>{query.data}</pre>
      ) : (
        <p className="empty-state" role="status">
          {tr('这次提交没有公开的报错信息。', 'No public diagnostic is available for this submission.')}
        </p>
      )}
    </dialog>,
    document.body,
  )
}

function DiagnosticLink({ run, label }) {
  const [open, setOpen] = useState(false)
  const visible = useExitValue(open)
  const source = useRef(null)
  return (
    <>
      <button
        type="button"
        ref={source}
        className="evidence-link"
        aria-haspopup="dialog"
        onClick={() => {
          source.current.focus({ preventScroll: true })
          setOpen(true)
        }}
      >
        {label}
      </button>
      {visible && (
        <RunDiagnostic
          run={run}
          active={open}
          onClose={() => {
            setOpen(false)
            if (document.activeElement === source.current) markReturn(source.current)
          }}
        />
      )}
    </>
  )
}

export function RunLink({ run, label = strings.run }) {
  if (run.verdict === 'REJECTED' || run.kind === 'rejected') return <DiagnosticLink run={run} label={label} />
  return (
    <a className="evidence-link" href={runHref(run)}>
      {label}{' '}
      <span className="external-arrow" aria-hidden>
        ↗
      </span>
    </a>
  )
}

export function Pager({ id, label, page, pages, change, busy }) {
  const [draft, setDraft] = useState(String(page))
  useEffect(() => setDraft(String(page)), [page])
  const commit = () => {
    const next = /^\d+$/.test(draft) ? Math.max(1, Math.min(pages, Number(draft))) : page
    setDraft(String(next))
    if (next !== page) change(next)
  }
  function button(name, title, icon, target) {
    return (
      <button
        type="button"
        className="pager-btn"
        id={id + '-' + name}
        aria-label={title}
        title={title}
        disabled={busy || target < 1 || target > pages || target === page}
        onClick={() => change(target)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d={icon} />
        </svg>
      </button>
    )
  }
  return (
    <nav className="pager-bar" id={id + '-pages'} aria-label={label}>
      <div className="pager-group">
        {button('first', tr('首页', 'First'), 'M4 3.5v9M11.5 3.5L7 8l4.5 4.5', 1)}
        {button('prev', tr('上一页', 'Previous'), 'M10 3.5L5.5 8 10 12.5', page - 1)}
      </div>
      <label className="pager-jump">
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          id={id + '-input'}
          className="pager-input"
          value={draft}
          aria-label={label}
          disabled={busy || pages <= 1}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <span className="pager-sep" aria-hidden="true">
          /
        </span>
        <span id={id + '-total'} className="pager-total">
          {pages}
        </span>
      </label>
      <div className="pager-group">
        {button('next', tr('下一页', 'Next'), 'M6 3.5L10.5 8 6 12.5', page + 1)}
        {button('last', tr('末页', 'Last'), 'M4.5 3.5L9 8l-4.5 4.5M12 3.5v9', pages)}
      </div>
      <span id={id + '-page'} className="sr-only" aria-live="polite">
        {page} / {pages}
      </span>
    </nav>
  )
}
