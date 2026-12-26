import { memo, useState } from 'react'
import { useQuery, useIsFetching, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  RefreshCw,
  Star,
  History,
  Activity,
  ChevronRight,
} from 'lucide-react'
import { allowAutoRead } from '../../api/http.mjs'
import { taskPageQuery, taskQuery } from '../../api/tasks.mjs'
import { useTaskPage } from '../../hooks'
import { Formula, Loading, Failure } from '../../components/Common'
import { useChangeMark } from './feedback'
import { Verdict, TaskDialog } from '../../components/TaskDialog'
import { locale, lang, strings, tr } from '../../js/config.mjs'
import { assigned, canClaim } from '../../js/tasks.mjs'
import { localize } from '../../js/overview.mjs'
import { SaveTask, useSaved } from './SavedTasks'
import { publicId, statusHash, statusTerm, maxSaved } from './saved.mjs'
import { libraryHash, navigation } from './workspace.mjs'
import { mainPrograms } from './profile'

const pages = navigation(lang, true)
const keywordParams = (q) => ({ q, state: 'all', page: 1 })

function SearchForm({ term, example }) {
  const client = useQueryClient()
  const [input, setInput] = useState(term)
  function submit(event) {
    event.preventDefault()
    if (term && term === input.trim()) {
      const taskKey = taskQuery(term).queryKey
      const exact = publicId(term) && client.getQueryState(taskKey)?.error?.status !== 404
      const queryKey = exact ? taskKey : taskPageQuery(keywordParams(term)).queryKey
      client.refetchQueries(
        { queryKey, exact: true, type: 'active', predicate: allowAutoRead },
        { cancelRefetch: false },
      )
      return
    }
    location.hash = statusHash(input)
  }
  return (
    <>
      <form className="status-form" role="search" onSubmit={submit}>
        <label>
          <Search size={20} aria-hidden />
          <input
            required
            type="search"
            autoComplete="off"
            maxLength={160}
            spellCheck="false"
            aria-label={tr('公开题号或关键词', 'Public lemma ID or keyword')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={tr('输入公开题号或关键词', 'Public lemma ID or keyword')}
          />
        </label>
        <button type="submit" disabled={!input.trim()}>
          {tr('查询', 'Look up')}
          <ArrowRight size={16} aria-hidden />
        </button>
      </form>
      <div className="status-suggestions">
        {term ? (
          <a href="#status">{tr('清除查询', 'Clear search')}</a>
        ) : (
          example && (
            <>
              <span>{tr('试查最近核验', 'Recent example')}</span>
              <a href={statusHash(example)}>
                <code>{example}</code>
              </a>
            </>
          )
        )}
      </div>
    </>
  )
}
const StatusRow = memo(function StatusRow({ gap, open, stale = false, checked }) {
  const row = useChangeMark(
    [
      gap.id,
      gap.proved,
      gap.assignment,
      gap.active_claims,
      gap.pending_verifications,
      gap.resolved,
      stale,
    ].join('/'),
  )
  return (
    <article ref={row} className="status-row" data-task-row={gap.id}>
      <div className="status-top">
        <code>{gap.id}</code>
        {stale ? (
          <span role="status">{tr('上次结果 · 刷新失败', 'Previous data · Update failed')}</span>
        ) : (
          <Verdict gap={gap} />
        )}
        {!stale && gap.parallel === true && assigned(gap) && canClaim(gap) && (
          <span className="parallel-note">{tr('可并行领取', 'Parallel claims open')}</span>
        )}
      </div>
      <button
        className="status-statement"
        title={tr('查看题目详情', 'View task details')}
        type="button"
        aria-haspopup="dialog"
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true })
          open(gap.id)
        }}
      >
        <Formula>{localize(gap.plain_statement, lang) || gap.id}</Formula>
        <ChevronRight size={18} aria-hidden />
      </button>
      <div className="status-facts">
        {Number.isSafeInteger(gap.active_claims) && (
          <span>
            {tr('进行中', 'In progress')} <b>{gap.active_claims}</b>
          </span>
        )}
        {Number.isSafeInteger(gap.pending_verifications) && (
          <span>
            {tr('待核验', 'Pending')} <b>{gap.pending_verifications}</b>
          </span>
        )}
        {gap.reward_pool?.opened_at && Number.isSafeInteger(gap.reward_pool.points) ? (
          <span>
            {tr('共享奖池', 'Pool')} {gap.reward_pool.points.toLocaleString(locale)} {strings.pointsUnit}
          </span>
        ) : Number.isSafeInteger(gap.settled_points) ? (
          <span>
            {tr('已结算', 'Settled')} {gap.settled_points.toLocaleString(locale)} {strings.pointsUnit}
          </span>
        ) : (
          !gap.claims_closed &&
          !gap.proved &&
          !gap.resolved &&
          Number.isSafeInteger(gap.points) && (
            <span>
              {gap.points.toLocaleString(locale)} {strings.pointsUnit}
            </span>
          )
        )}
        {checked > 0 && (
          <time dateTime={new Date(checked).toISOString()}>
            {tr('查询于 ', 'Checked ')}
            {new Date(checked).toLocaleTimeString(locale)}
          </time>
        )}
        <SaveTask id={gap.id} />
      </div>
    </article>
  )
})
function RefreshSaved({ ids }) {
  const client = useQueryClient()
  const options = {
    queryKey: ['task'],
    type: 'active',
    predicate: (q) => ids.includes(q.queryKey[2]) && allowAutoRead(q),
  }
  const busy = useIsFetching(options) > 0
  return (
    <button
      type="button"
      aria-busy={busy}
      disabled={busy}
      aria-label={tr('刷新关注', 'Refresh followed tasks')}
      title={tr('更新所有关注题目的公开状态', 'Check followed tasks now')}
      onClick={() => client.refetchQueries(options, { cancelRefetch: false })}
    >
      <RefreshCw size={15} />
    </button>
  )
}
const Watched = memo(function Watched({ id, open }) {
  const query = useQuery(taskQuery(id))
  if (query.data)
    return <StatusRow gap={query.data} open={open} checked={query.dataUpdatedAt} stale={query.isError} />
  if (query.isPending) return <Loading />
  return (
    <article className="status-row">
      <code>{id}</code>
      <Failure query={query} />
      <SaveTask id={id} />
    </article>
  )
})
const Matches = memo(function Matches({ term, open }) {
  // IDs resolve directly, including IDs absent from the current catalogue.
  // A partial ID still gets a keyword search if there is no direct hit.
  const exact = useQuery(taskQuery(publicId(term) ? term : null))
  const fallback = !publicId(term) || (exact.error?.status === 404 && !exact.data)
  const matches = useTaskPage(keywordParams(term), fallback)
  const query = fallback ? matches : exact
  const hit = exact.data
  const count = hit ? 1 : matches.data?.total
  const rows = hit ? [hit] : matches.data?.gaps.slice(0, 6)
  return (
    <section className="status-block" aria-labelledby="match-head" aria-busy={query.isFetching}>
      <div className="status-caption">
        <h2 id="match-head">
          {tr('查询结果', 'Results')} {count != null && <small>{count.toLocaleString(locale)}</small>}
        </h2>
        {count > 6 && <a href={libraryHash({ q: term })}>{tr('查看全部', 'See all')} →</a>}
        <button
          type="button"
          aria-label={tr('刷新查询', 'Refresh results')}
          title={tr('刷新查询', 'Refresh results')}
          aria-busy={query.isFetching}
          disabled={query.isFetching || query.error?.status === 410}
          onClick={() => query.refetch()}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      {query.isPending ? (
        <Loading />
      ) : !query.data && query.isError ? (
        <Failure query={query} />
      ) : rows?.length ? (
        rows.map((g) => (
          <StatusRow key={g.id} gap={g} checked={query.dataUpdatedAt} stale={query.isError} open={open} />
        ))
      ) : (
        <p className="status-empty" role="status">
          {tr(
            '未匹配到公开题目。检查题号，或改用命题里的关键词。',
            'No public match. Check the ID or try part of the statement.',
          )}{' '}
          <a href="#library">{tr('浏览引理库', 'Browse the library')} →</a>
        </p>
      )}
    </section>
  )
})

export default function TaskStatus({ hash, overview }) {
  const term = statusTerm(hash)
  const ids = useSaved()
  const [selected, setSelected] = useState(null)
  const example = overview?.results?.[0]?.lemma_id
  return (
    <div className="watch-page">
      <div className="workspace-title">
        <div>
          <h1>{pages.status.label}</h1>
          <p>
            {tr(
              '免登录查看公开进度。请勿输入私人回执、密码或令牌。',
              'Check public progress without signing in. Never enter private receipts, passwords or tokens.',
            )}
          </p>
        </div>
      </div>
      <div className="watch-layout">
        <div className="watch-primary">
          <SearchForm key={term} term={term} example={example} />
          {term && <Matches term={term} open={setSelected} />}
          <section className="status-block" aria-labelledby="saved-head">
            <div className="status-caption">
              <h2 id="saved-head">
                <Star size={19} aria-hidden />
                {tr('我的关注', 'Following')}{' '}
                <small>
                  {ids.length} / {maxSaved}
                </small>
              </h2>
              <a href={libraryHash({ state: 'available' })}>
                {tr('看看可领取的题', 'Browse available tasks')} →
              </a>
              {ids.length > 0 && <RefreshSaved ids={ids} />}
            </div>
            {!ids.length && (
              <p className="saved-hint">
                {tr(
                  '在题目详情或查询结果点星标，下次打开「查状态」就能看到进度。只在此浏览器保存题号。',
                  'Star a result or a lemma to follow it here. Only public IDs are saved in this browser.',
                )}
              </p>
            )}
            {ids.map((id) => (
              <Watched key={id} id={id} open={setSelected} />
            ))}
          </section>
        </div>
        <aside className="watch-aside">
          <h2>{tr('查哪种进度？', 'Looking for something else?')}</h2>
          {[
            [History, 'records'],
            [Activity, 'ci'],
            [Star, 'rankings'],
          ].map(([Icon, key]) => (
            <a key={key} href={pages[key].href}>
              <Icon size={18} aria-hidden />
              <span>
                <strong>{pages[key].label}</strong>
                <small>{pages[key].hint}</small>
              </span>
              {key === 'ci' ? <ArrowUpRight size={16} /> : <ArrowRight size={16} />}
            </a>
          ))}
          <details>
            <summary>{tr('查自己的私密提交', 'Find my private receipt')}</summary>
            <p>
              {tr(
                '用提交时的账号和工作目录，将上传回执中的 status_cmd 交给你的 AI 助手执行。只查状态，保留回执在本地。',
                'In the account and workspace used for submission, ask your assistant to run the status_cmd from your receipt. Keep the results private.',
              )}
            </p>
          </details>
        </aside>
      </div>
      <TaskDialog id={selected} onClose={() => setSelected(null)} programs={mainPrograms} />
    </div>
  )
}
