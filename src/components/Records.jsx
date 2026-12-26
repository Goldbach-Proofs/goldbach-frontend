import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ACTIVITY_PAGE_SIZE,
  RECORD_PAGE_SIZE,
  eventTime,
  locale,
  repository,
  strings,
  topic,
  tr,
} from '../js/config.mjs'
import { agentName } from '../js/dom.mjs'
import { fetchPublicJson } from '../api/http.mjs'
import { useNearScreen } from '../hooks'
import { Failure, Loading, Pager, RunLink } from './Common'
import {
  useExitValue,
  useRetainedPage,
  useListChange,
  markReturn,
  useChangeMark,
} from '../features/desks/feedback'
import { RecordLinks } from '../content/Introduction'

const Activity = memo(function Activity({ event }) {
  const date = new Date(typeof event.at === 'number' ? event.at * 1000 : event.at)
  return (
    <li className="activity-item">
      <div className="activity-details">
        <strong>{strings.activities[event.kind] || strings.event}</strong>
        <div className="activity-byline">
          <span>{event.handle || strings.participant}</span>
          <code>{event.lemma_id}</code>
        </div>
      </div>
      <div className="activity-links">
        {Number.isFinite(date.getTime()) && (
          <time dateTime={date.toISOString()}>{eventTime.format(date)}</time>
        )}
        {event.run_id > 0 ? (
          <RunLink key={event.run_id} run={event} />
        ) : (
          event.pr > 0 && (
            <a className="evidence-link" href={repository + '/pull/' + event.pr}>
              {strings.pullRequest} ↗
            </a>
          )
        )}
      </div>
    </li>
  )
})

export function Community({ desk, failed, waiting }) {
  const [current, setPage] = useState(1)
  const events = desk?.activities ?? []
  const pages = Math.max(1, Math.ceil(events.length / ACTIVITY_PAGE_SIZE))
  const page = Math.min(pages, current)
  const list = useListChange(events.length ? page : null)
  const activeCount = useChangeMark(desk?.active)
  const sessions = useChangeMark(desk?.sessions)
  return (
    <section className="section" id="community" aria-labelledby="community-title">
      <div className="section-heading">
        <div>
          <h2 id="community-title">{tr('社区动态', 'Community activity')}</h2>
          <p>
            {tr(
              '查看引理领取、提交和权威 Lean 验证结果。',
              'Follow claims, submissions, and Lean verification results.',
            )}
          </p>
        </div>
        <dl className="desk-counts">
          <div>
            <dt>{tr('活跃会话', 'Active sessions')}</dt>
            <dd ref={activeCount} id="desk-active">
              {desk?.active?.toLocaleString(locale) ?? '—'}
            </dd>
          </div>
          <div>
            <dt>{tr('累计会话', 'Total sessions')}</dt>
            <dd ref={sessions} id="desk-sessions">
              {desk?.sessions?.toLocaleString(locale) ?? '—'}
            </dd>
          </div>
        </dl>
      </div>
      {failed && (
        <p className="desk-notice" id="desk-notice" role="status">
          {desk ? strings.stale : strings.deskUnavailable}
        </p>
      )}
      <div className="community-grid">
        <section className="community-card" aria-labelledby="activity-title">
          <h3 id="activity-title">{tr('最近动态', 'Recent activity')}</h3>
          <ol ref={list} className="community-list" id="desk-activity">
            {events.length ? (
              events
                .slice((page - 1) * ACTIVITY_PAGE_SIZE, page * ACTIVITY_PAGE_SIZE)
                .map((event, i) => (
                  <Activity
                    key={JSON.stringify([event.at, event.lemma_id, event.kind, event.run_id, i])}
                    event={event}
                  />
                ))
            ) : waiting ? (
              <li>
                <Loading fill="rows" />
              </li>
            ) : (
              <li className="empty-state">{desk ? strings.noActivity : '—'}</li>
            )}
          </ol>
          <Pager
            id="activity"
            label={tr('社区动态分页', 'Activity pages')}
            page={page}
            pages={pages}
            change={setPage}
          />
        </section>
      </div>
    </section>
  )
}

function Manifest({ run }) {
  const [open, setOpen] = useState(false)
  const visible = useExitValue(open)
  const params = { run: run.run_id, attempt: run.run_attempt }
  const query = useQuery({
    queryKey: ['manifest', topic, params],
    enabled: open && !run.manifest,
    staleTime: Infinity,
    queryFn: ({ signal }) => fetchPublicJson('api/record-manifest?' + new URLSearchParams(params), signal),
  })
  const manifest = run.manifest || query.data?.manifest
  return (
    <details className="manifest" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{strings.manifest}</summary>
      {visible &&
        (manifest ? (
          <pre>{JSON.stringify(manifest, null, 2)}</pre>
        ) : query.isError ? (
          <Failure query={query} />
        ) : (
          <Loading />
        ))}
    </details>
  )
}

const identity = (run) => run.run_id + '/' + run.run_attempt
const indexRuns = (runs) => new Map(runs.map((run) => [identity(run), run]))

const Record = memo(function Record({ run }) {
  const status = run.verdict === 'ACCEPTED' ? 'accepted' : 'rejected'
  const agent = run.agent
  return (
    <article data-run={identity(run)}>
      <div className="log-entry">
        <div className="log-main">
          <code className="log-id">{run.lemma_id}</code>
          <div className="log-meta">
            <span className="log-note">
              {strings.attempt} {run.run_attempt} · #{run.run_id}
            </span>
            {run.kind && run.kind !== 'prove' && <span className="log-note">{run.kind}</span>}
            {agent && (
              <span className="log-note agent-attribution">
                {tr('模型：', 'Model: ')}
                {agentName(agent.model)} · Harness: {agentName(agent.harness)}
                {agent.harness_version &&
                  agent.harness_version !== 'unknown' &&
                  ' ' + agent.harness_version}{' '}
                ·{' '}
                {agent.source === 'self_reported'
                  ? tr('提交者自报', 'Self-reported')
                  : tr('未记录', 'Unrecorded')}
              </span>
            )}
          </div>
        </div>
        <span className={'verdict verdict-' + status}>{strings[status]}</span>
        <RunLink run={run} />
      </div>
      {(run.has_manifest || run.manifest) && <Manifest run={run} />}
    </article>
  )
})

export function Records({ latest }) {
  const [ref, visible] = useNearScreen()
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['records', topic, page, page === 1 ? latest?.run_id + '/' + latest?.run_attempt : null],
    queryFn: async ({ signal }) => {
      const result = await fetchPublicJson(
        'api/records?' + new URLSearchParams({ view: 'summary', page, limit: RECORD_PAGE_SIZE }),
        signal,
      )
      return { ...result, page: result.page ?? page }
    },
    enabled: visible,
  })
  const data = useRetainedPage(query.data, topic)
  const list = useListChange(data?.page)
  const previous = useRef(null)
  const [reading, setReading] = useState(null)
  // Preserve order, not stale verdicts, while someone reads a manifest.
  // Explicit paging always wins. No extra request when revealing the new rows.
  const fresh = data?.results
  const held = reading?.page === data?.page ? reading?.results : null
  const pending =
    held &&
    fresh &&
    held !== fresh &&
    (held.length !== fresh.length || held.some((run, i) => identity(run) !== identity(fresh[i])))
  const results = useMemo(() => {
    if (!pending) return fresh
    const current = indexRuns(fresh)
    return held.map((old) => current.get(identity(old)) ?? old)
  }, [fresh, held, pending])
  function onToggle(event) {
    if (!event.target.matches('details.manifest')) return
    if (event.target.open) setReading((old) => old ?? data)
    else if (!pending && !list.current?.querySelector('details[open]')) setReading(null)
  }
  useLayoutEffect(() => {
    if (!data || !list.current) return
    const before = previous.current
    if (before && before.page === data.page && before.results !== results) {
      const previousRuns = indexRuns(before.results)
      const currentRuns = indexRuns(results)
      for (const row of list.current.querySelectorAll('[data-run]')) {
        const key = row.dataset.run
        const old = previousRuns.get(key)
        const now = currentRuns.get(key)
        if (!old || old.verdict !== now?.verdict) markReturn(row)
      }
    }
    previous.current = { page: data.page, results }
    if (reading && reading.page !== data.page) setReading(null)
  }, [data, reading, results])
  function showLatest() {
    const heading = document.getElementById('recent-runs')
    heading.focus({ preventScroll: true })
    setReading(null)
  }
  const pages = Math.max(1, data?.pages || Math.ceil((data?.total || 0) / RECORD_PAGE_SIZE))
  return (
    <section className="section" id="records" aria-labelledby="records-title">
      <div className="section-heading">
        <div>
          <h2 id="records-title">{tr(topic ? '验证日志' : '核验日志', 'Verification log')}</h2>
          <p>
            {tr(
              '按运行从新到旧。一次验证尝试只判定它对应的引理。',
              'Newest runs first. Each verification attempt judges only its own lemma.',
            )}
          </p>
        </div>
        <RecordLinks topic={topic} />
      </div>
      <div className="records-card" ref={ref}>
        <h3 id="recent-runs" tabIndex={-1}>
          {tr('最近核验', 'Recent checks')}
          {pending && (
            <button className="reveal-runs" type="button" onClick={showLatest}>
              {tr('有新记录 · 显示最新', 'Updates · Show latest')}
            </button>
          )}
        </h3>
        {query.isError && (
          <Failure
            query={query}
            text={
              !data
                ? strings.failure
                : page !== data.page
                  ? tr('翻页失败，仍显示上一页内容。', 'Page unavailable. Showing the previous results.')
                  : strings.stale
            }
          />
        )}
        <div
          ref={list}
          className="log"
          id="verification-log"
          onToggleCapture={onToggle}
          aria-busy={query.isFetching}
        >
          {!data ? (
            !query.isError && <Loading fill="rows" />
          ) : results.length ? (
            results.map((run) => <Record key={identity(run)} run={run} />)
          ) : (
            <p className="empty-state">{strings.noRecords}</p>
          )}
        </div>
        <Pager
          id="record"
          label={tr(topic ? '验证日志分页' : '核验日志分页', 'Log pages')}
          page={data?.page || page}
          pages={pages}
          change={(next) => (next === page && query.isError ? query.refetch() : setPage(next))}
          busy={query.isFetching}
        />
      </div>
    </section>
  )
}
