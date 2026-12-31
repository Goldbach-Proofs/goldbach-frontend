import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigation } from '../components/Navigation'
import { Formula, Loading } from '../components/Common'
import { Badge, CardExcerpt } from '../components/PaperBadge'
import { ProofRankings, refreshProofRankings } from '../components/ProofRankings'
import { rankingOwner } from '../js/proof-rankings.mjs'
import { markReturn } from '../features/desks/feedback'
import { openDialog } from '../js/origin.mjs'
import { lang, tr } from '../js/config.mjs'
import { deskPath } from '../js/routes.mjs'
import { frontendData, safeLink } from '../js/frontend.mjs'
import { publicReadPolicy } from '../api/http.mjs'
import { useTitle } from '../hooks'
import {
  GRADE_KEYS,
  HANDLE_RE,
  PAGE_SIZE,
  acceptedAt,
  excerptOf,
  formatDate,
  formatDateTime,
  gradeInfo,
  hashStr,
  proofHref,
  statsFromPayload,
  tiers,
  titleOf,
} from '../js/my-proofs.mjs'
import './papers.css'
import './my-proofs.css'

const emptyItems = []

function withCount(label, count) {
  return lang === 'zh' ? label + '（' + count + '）' : label + ' (' + count + ')'
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    document.body.appendChild(area)
    area.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    area.remove()
    return ok
  }
}

function CopyButton({ text, label }) {
  const [status, setStatus] = useState('')
  async function copy() {
    const ok = await copyText(text)
    setStatus(ok ? tr('已复制 ✓', 'Copied ✓') : tr('复制失败', 'Copy failed'))
    window.setTimeout(() => setStatus(''), 1400)
  }
  return (
    <button type="button" onClick={copy}>
      {status || label}
    </button>
  )
}

function metaBox(label, value) {
  if (!value) return null
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function ProofDetailDialog({ item, ownerHandle, opener, onClose }) {
  const detail = useRef(null)
  useLayoutEffect(() => {
    const dialog = detail.current
    if (!dialog || dialog.open) return
    opener?.focus?.({ preventScroll: true })
    openDialog(dialog, opener)
  }, [item, opener])
  const info = gradeInfo(item.rarity)
  const title = titleOf(item)
  const sub = item.submission || {}
  const proofLink = proofHref(item.file)
  const deskLink = deskPath(item.desk) + '?lang=' + lang
  const detailDate = formatDateTime(acceptedAt(item))
  const gradeLabel = info.grade
    ? info.grade + ' · ' + info.zh + (item.power != null ? ' · ' + tr('力量', 'Power') + ' ' + item.power : '')
    : info.zh
  const brief = []
  if (item.brief?.zh) brief.push(item.brief.zh)
  if (item.brief?.en && item.brief.en !== item.brief.zh) brief.push(item.brief.en)
  function handleClose() {
    if (opener?.isConnected && document.activeElement === opener) markReturn(opener)
    onClose()
  }
  return (
    <dialog
      ref={detail}
      className="paper-detail"
      data-grade={info.grade}
      aria-label={title}
      onClose={handleClose}
    >
      <form method="dialog">
        <button>{tr('关闭', 'Close')} ×</button>
      </form>
      <h2>
        <Formula>{title}</Formula>
      </h2>
      <p className="paper-authors">
        @{ownerHandle} · {item.desk}
      </p>
      <div className="mp-detail-grid">
        {metaBox(tr('题号', 'Task'), item.task_id)}
        {metaBox(tr('研究台', 'Desk'), item.desk)}
        {metaBox(tr('模块', 'Module'), item.module)}
        {metaBox(tr('等级', 'Grade'), gradeLabel)}
        {metaBox(tr('点值', 'Points'), item.points ? String(item.points) : item.points_awarded ? String(item.points_awarded) : '')}
        {metaBox(tr('提交模型', 'Model'), sub.model ? sub.model + (sub.harness ? ' / ' + sub.harness : '') : '')}
        {metaBox(tr('提交编号', 'Submission'), sub.id)}
        {metaBox(tr('通过时间', 'Accepted'), detailDate)}
        {metaBox(tr('路线 / 角色', 'Route / role'), [item.route_id, item.role].filter(Boolean).join(' / '))}
        {metaBox(tr('来源文件', 'File'), item.file)}
      </div>
      {item.plain?.zh && (
        <>
          <h3>{tr('中文命题', 'Chinese statement')}</h3>
          <Formula as="p" className="paper-summary" inline={false}>
            {item.plain.zh}
          </Formula>
        </>
      )}
      {item.plain?.en && (
        <>
          <h3>{tr('英文命题', 'English statement')}</h3>
          <Formula as="p" className="paper-summary" inline={false}>
            {item.plain.en}
          </Formula>
        </>
      )}
      {brief.length > 0 && (
        <>
          <h3>{tr('证明要点', 'Proof highlights')}</h3>
          {brief.map((text, index) => (
            <Formula key={index} as="p" className="paper-summary" inline={false}>
              {text}
            </Formula>
          ))}
        </>
      )}
      {item.source && (
        <>
          <h3>{tr('来源与许可', 'Source and licence')}</h3>
          <p className="paper-summary">{item.source}</p>
        </>
      )}
      {item.statement && (
        <>
          <h3>{tr('LEAN 冻结命题', 'Frozen Lean statement')}</h3>
          <pre className="mp-code">{item.statement}</pre>
        </>
      )}
      <div className="paper-tools paper-links">
        <a href={deskLink} target="_blank" rel="noreferrer">
          {tr('研究台', 'Desk')} ↗
        </a>
        {proofLink && (
          <a href={safeLink(proofLink) || proofLink} target="_blank" rel="noreferrer">
            {tr('证明源码', 'Proof source')} ↗
          </a>
        )}
        <CopyButton text={item.module || item.task_id} label={tr('复制模块名', 'Copy module')} />
        <CopyButton text={item.task_id} label={tr('复制题号', 'Copy task ID')} />
      </div>
    </dialog>
  )
}

const ProofCard = memo(function ProofCard({ item, ownerHandle, onOpen }) {
  const info = gradeInfo(item.rarity)
  const title = titleOf(item)
  const excerpt = excerptOf(item)
  const sub = item.submission || {}
  const date = formatDate(acceptedAt(item))
  const proofLink = proofHref(item.file)
  const deskLink = deskPath(item.desk) + '?lang=' + lang
  const model = sub.model ? ' · ' + tr('模型', 'Model') + ' ' + sub.model : ''
  return (
    <article className="paper-entry" data-grade={info.grade}>
      <div className="paper-tools paper-head">
        <Badge grade={item.rarity} variant={hashStr(item.task_id)} />
      </div>
      <div className="paper-tools">
        <span className="paper-label">{item.desk}</span>
        <span className="paper-id" title={item.task_id}>
          {item.task_id}
        </span>
        <time>{date}</time>
      </div>
      <h2>
        <button type="button" className="mp-title-button" onClick={(e) => onOpen(item, e.currentTarget)}>
          <Formula>{title}</Formula>
        </button>
      </h2>
      <p className="paper-authors">
        @{ownerHandle}
        {model}
      </p>
      {excerpt && <CardExcerpt>{excerpt}</CardExcerpt>}
      <button
        className="paper-expand"
        type="button"
        aria-haspopup="dialog"
        onClick={(e) => onOpen(item, e.currentTarget)}
      >
        {tr('展开详情', 'Details')}
      </button>
      <div className="paper-tools paper-links">
        <a href={deskLink} target="_blank" rel="noreferrer">
          {tr('研究台', 'Desk')} ↗
        </a>
        {proofLink && (
          <a href={safeLink(proofLink) || proofLink} target="_blank" rel="noreferrer">
            {tr('证明源码', 'Proof source')} ↗
          </a>
        )}
        <CopyButton text={item.module || item.task_id} label={tr('复制模块名', 'Copy module')} />
      </div>
    </article>
  )
})

function HandleForm({ draft, setDraft, error, setError, onSubmit }) {
  return (
    <form className="mp-handle-form" onSubmit={onSubmit}>
      <label htmlFor="mp-handle-input">{tr('或者手动输入 GitHub 用户名', 'Or enter a GitHub username')}</label>
      <div className="mp-handle-row">
        <input
          id="mp-handle-input"
          type="text"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            if (error) setError('')
          }}
          placeholder={tr('GitHub 用户名，例如 octocat', 'GitHub username, e.g. octocat')}
          autoComplete="off"
          spellCheck="false"
          maxLength={39}
        />
        <button className="mp-btn" type="submit">
          {tr('查看', 'View')}
        </button>
      </div>
      {error && (
        <p className="mp-hint mp-error-text" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

export default function MyProofs() {
  useTitle(
    tr('我的成果 · Goldbach', 'My proofs · Goldbach'),
    tr(
      '查看当前 GitHub 账号已通过 Goldbach 权威 Lean 核验的题目。',
      'See the problems your GitHub account has passed authoritative Lean verification for.',
    ),
  )
  const [handle, setHandle] = useState(() => {
    const raw = (new URLSearchParams(location.search).get('handle') || '').trim()
    return HANDLE_RE.test(raw) ? raw : ''
  })
  const [draft, setDraft] = useState('')
  const [handleError, setHandleError] = useState('')
  const [grade, setGrade] = useState('all')
  const [desk, setDesk] = useState('all')
  const [sort, setSort] = useState('recent')
  const [search, setSearch] = useState('')
  const [serverSearch, setServerSearch] = useState('')
  const [page, setPage] = useState(0)
  const client = useQueryClient()
  const [activeProof, setActiveProof] = useState(null)
  const openProof = useCallback((item, opener) => setActiveProof({ item, opener }), [])
  useEffect(() => {
    const next = search.trim().slice(0, 200)
    if (next === serverSearch) return
    const timer = window.setTimeout(() => {
      setServerSearch(next)
      setPage(0)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search, serverSearch])
  const query = useQuery({
    queryKey: ['my-proofs', lang, handle, page, grade, desk, sort, serverSearch],
    queryFn: ({ signal }) => {
      const params = { page: String(page + 1), limit: String(PAGE_SIZE) }
      if (handle) params.handle = handle
      if (grade !== 'all') params.grade = grade === '' ? 'none' : grade
      if (desk !== 'all') params.desk = desk
      if (sort !== 'recent') params.sort = sort
      if (serverSearch) params.q = serverSearch.slice(0, 200)
      return frontendData('my-proofs', params, signal)
    },
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[2] === handle ? previousData : undefined,
    staleTime: 30000,
    gcTime: 60000,
    refetchOnWindowFocus: false,
    ...publicReadPolicy,
  })
  useEffect(() => {
    setGrade('all')
    setDesk('all')
    setSort('recent')
    setSearch('')
    setServerSearch('')
    setPage(0)
    setActiveProof(null)
  }, [handle])
  function applyHandle(raw) {
    const value = String(raw || '').trim().replace(/^@/, '')
    if (!HANDLE_RE.test(value)) {
      setHandleError(tr('请输入合法的 GitHub 用户名（字母、数字、连字符，最长 39 位）。', 'Enter a valid GitHub username (letters, digits or hyphens, up to 39 characters).'))
      return
    }
    setHandleError('')
    setHandle(value)
    const url = new URL(location.href)
    url.searchParams.set('handle', value)
    history.replaceState(null, '', url.toString())
  }
  function clearHandle() {
    setHandle('')
    setDraft('')
    setHandleError('')
    const url = new URL(location.href)
    url.searchParams.delete('handle')
    history.replaceState(null, '', url.toString())
  }
  function submitHandle(event) {
    event.preventDefault()
    applyHandle(draft)
  }
  const data = query.data
  const owner = rankingOwner(data, handle)
  function refresh() {
    query.refetch()
    if (owner) refreshProofRankings(client)
  }
  const items = data?.items || emptyItems
  const stats = useMemo(() => statsFromPayload(data, items), [data, items])
  const pages = Math.max(1, data?.pages || 1)
  const current = Math.max(0, (data?.page || page + 1) - 1)
  const total = data?.total ?? items.length
  const acceptedTotal = data?.accepted_count ?? total
  const visible = items
  useEffect(() => {
    if (!query.isPlaceholderData && data?.page && data.page - 1 !== page) setPage(data.page - 1)
  }, [query.isPlaceholderData, data?.page, page])
  const viewingPublic = data?.state === 'public'
  const waiting = data?.state === 'login' || data?.state === 'link'
  let subtitle = tr('正在读取已通过权威 Lean 核验的题目…', 'Loading accepted proofs…')
  if (query.isError) subtitle = tr('暂时无法读取已通过的题目。', 'Accepted proofs are temporarily unavailable.')
  else if (data?.state === 'ready') {
    subtitle = tr(
      '@' + data.handle + ' 已通过 ' + data.accepted_count + ' 道题目（仅统计已通过权威核验的记录）。',
      '@' + data.handle + ' has ' + data.accepted_count + (data.accepted_count === 1 ? ' accepted proof.' : ' accepted proofs.'),
    )
  } else if (viewingPublic) {
    subtitle = tr(
      '正在查看 @' + data.handle + ' 的公开成果（' + data.accepted_count + ' 道已通过题目）。',
      'Viewing @' + data.handle + '’s public record (' + data.accepted_count + ' accepted proofs).',
    )
  } else if (data?.state === 'link') {
    subtitle = tr('当前知乎账号还没有绑定 GitHub 账号。', 'Your Zhihu account is not linked to GitHub yet.')
  } else if (data?.state === 'login') {
    subtitle = tr('登录知乎后会自动识别你绑定的 GitHub 账号。', 'Sign in with Zhihu to detect your linked GitHub account.')
  }
  function selectGrade(next) {
    setGrade(next)
    setPage(0)
  }
  function movePage(next) {
    setPage(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  return (
    <>
      <Navigation />
      <main id="main" className="shell paper-library my-proofs">
        <header className="mp-hero">
          <p className="mp-eyebrow">GOLDBACH PROOFS · MY RECORD</p>
          <h1>{tr('我的成果', 'My proofs')}</h1>
          <p className="mp-sub">{subtitle}</p>
          <div className="mp-actions">
            {viewingPublic && (
              <button className="mp-btn" type="button" onClick={clearHandle}>
                {tr('查看我的成果', 'View my proofs')}
              </button>
            )}
            <button className="mp-btn" type="button" onClick={refresh} disabled={query.isFetching}>
              {query.isFetching ? tr('刷新中…', 'Refreshing…') : tr('刷新', 'Refresh')}
            </button>
          </div>
        </header>
        {query.isPending ? (
          <Loading fill="rows" />
        ) : query.isError ? (
          <section className="mp-panel mp-error" role="alert">
            <h2>{tr('读取失败', 'Failed to load')}</h2>
            <p>{tr('暂时无法读取已通过的题目，请确认网络连接后重试。', 'Could not load your accepted proofs. Check your connection and try again.')}</p>
            <div className="mp-panel-actions">
              <button className="mp-btn mp-btn-primary" type="button" onClick={() => query.refetch()}>
                {tr('重试', 'Retry')}
              </button>
            </div>
          </section>
        ) : waiting ? (
          <section className="mp-panel mp-login">
            <h2>
              {data.state === 'link'
                ? tr('还差一步：绑定 GitHub 账号', 'One more step: link GitHub')
                : tr('登录知乎，自动识别你的 GitHub 账号', 'Sign in with Zhihu to find your GitHub account')}
            </h2>
            <p>
              {data.state === 'link'
                ? tr(
                    '当前知乎账号还没有绑定 GitHub。绑定后打开「我的成果」会自动显示你已通过的题目；也可以先在下面手动输入 GitHub 用户名查看公开记录。',
                    'Your Zhihu account is not linked to GitHub yet. Link it and this page will show your accepted proofs automatically; you can also enter a GitHub username below to view public records.',
                  )
                : tr(
                    '「我的成果」通过知乎账号绑定的 GitHub 用户名读取公开记录。登录并绑定后会自动显示你已通过的题目；也可以先在下面手动输入 GitHub 用户名查看公开记录。',
                    'My proofs reads public records through the GitHub account linked to your Zhihu account. Sign in and link GitHub to see your accepted proofs automatically; you can also enter a GitHub username below.',
                  )}
            </p>
            <div className="mp-panel-actions">
              <a className="mp-btn mp-btn-primary" href={'/auth/zhihu?lang=' + lang + '&next=my-proofs'}>
                {data.state === 'link'
                  ? tr('去绑定 GitHub 账号', 'Link GitHub account')
                  : tr('使用知乎登录 / 绑定 GitHub', 'Sign in with Zhihu / link GitHub')}
              </a>
            </div>
            <hr />
            <HandleForm
              draft={draft}
              setDraft={setDraft}
              error={handleError}
              setError={setHandleError}
              onSubmit={submitHandle}
            />
          </section>
        ) : (
          <>
            <section className="mp-stats" aria-label={tr('统计', 'Statistics')}>
              <div className="mp-stat">
                <b>{stats.accepted}</b>
                <span>{tr('已通过题目', 'Accepted proofs')}</span>
              </div>
              <div className="mp-stat">
                <b>{stats.desks}</b>
                <span>{tr('覆盖研究台', 'Desks covered')}</span>
              </div>
              <div className="mp-stat">
                <b>{stats.points}</b>
                <span>{tr('累计积分', 'Total points')}</span>
              </div>
              <div className="mp-stat" data-grade={stats.highest || undefined}>
                <b>{stats.highest || '—'}</b>
                <span>
                  {tr('最高等级', 'Highest grade')}
                  {stats.highest ? ' · ' + gradeInfo(stats.highest).zh : ''}
                </span>
              </div>
            </section>
            {owner && <ProofRankings key={data.state + ':' + owner} handle={owner} own={!viewingPublic} />}
            <div className="tier-bar" role="group" aria-label={tr('按等级筛选', 'Filter by grade')}>
              <button type="button" data-grade="all" aria-pressed={grade === 'all'} onClick={() => selectGrade('all')}>
                {tr('全部', 'All')} <span className="mp-tb-count">{stats.accepted}</span>
              </button>
              {GRADE_KEYS.filter((key) => stats.grades[key]).map((key) => (
                <button
                  key={key}
                  type="button"
                  data-grade={key}
                  title={tiers[key]?.join(' · ')}
                  aria-pressed={grade === key}
                  onClick={() => selectGrade(key)}
                >
                  {key} <span className="mp-tb-count">{stats.grades[key]}</span>
                </button>
              ))}
              {stats.grades[''] ? (
                <button
                  type="button"
                  data-grade=""
                  title={tiers[''].join(' · ')}
                  aria-pressed={grade === ''}
                  onClick={() => selectGrade('')}
                >
                  {tiers[''][1]} <span className="mp-tb-count">{stats.grades['']}</span>
                </button>
              ) : null}
            </div>
            <div className="paper-tools paper-filter mp-filter">
              <input
                type="search"
                maxLength={200}
                value={search}
                placeholder={tr('搜索题目、模块、题号或研究台', 'Search title, module, task or desk')}
                aria-label={tr('搜索题目', 'Search proofs')}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                aria-label={tr('研究台', 'Desk')}
                value={stats.deskCounts[desk] ? desk : 'all'}
                onChange={(e) => {
                  setDesk(e.target.value)
                  setPage(0)
                }}
              >
                <option value="all">{withCount(tr('全部研究台', 'All desks'), stats.desks)}</option>
                {Object.keys(stats.deskCounts)
                  .filter(Boolean)
                  .sort()
                  .map((slug) => (
                    <option key={slug} value={slug}>
                      {withCount(slug, stats.deskCounts[slug])}
                    </option>
                  ))}
              </select>
              <select
                aria-label={tr('排序方式', 'Sort order')}
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value)
                  setPage(0)
                }}
              >
                <option value="recent">{tr('最新通过', 'Newest')}</option>
                <option value="grade">{tr('等级优先', 'Grade first')}</option>
                <option value="power">{tr('难度值优先', 'Power first')}</option>
                <option value="alpha">{tr('题目名 A→Z', 'Title A→Z')}</option>
              </select>
            </div>
            <p className="mp-count">
              {total === acceptedTotal
                ? tr('共 ' + acceptedTotal + ' 道已通过题目', acceptedTotal + (acceptedTotal === 1 ? ' accepted proof' : ' accepted proofs'))
                : tr(
                    '显示 ' + total + ' / ' + acceptedTotal + ' 道已通过题目',
                    'Showing ' + total + ' of ' + acceptedTotal + ' accepted proofs',
                  )}
            </p>
            {visible.length ? (
              <div className="paper-grid mp-grid">
                {visible.map((item) => (
                  <ProofCard
                    key={item.submission?.id || item.task_id}
                    item={item}
                    ownerHandle={data.handle}
                    onOpen={openProof}
                  />
                ))}
              </div>
            ) : (
              <div className="mp-empty">
                <strong>{tr('没有符合条件的题目', 'No matching proofs')}</strong>
                <span>{tr('试试清除搜索或切换筛选条件。', 'Try clearing the search or changing filters.')}</span>
              </div>
            )}
            {activeProof && (
              <ProofDetailDialog
                key={activeProof.item.submission?.id || activeProof.item.task_id}
                item={activeProof.item}
                ownerHandle={data.handle}
                opener={activeProof.opener}
                onClose={() => setActiveProof(null)}
              />
            )}
            {pages > 1 && (
              <div className="paper-tools paper-pages mp-pages">
                <button type="button" disabled={!current} onClick={() => movePage(current - 1)}>
                  {tr('上一页', 'Previous')}
                </button>
                <span>
                  {current + 1} / {pages}
                </span>
                <button type="button" disabled={current + 1 >= pages} onClick={() => movePage(current + 1)}>
                  {tr('下一页', 'Next')}
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </>
  )
}
