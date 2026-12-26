import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Trophy } from 'lucide-react'
import { allowAutoRead, fetchPublicJson, publicReadPolicy } from '../api/http.mjs'
import { overviewQuery } from '../api/overview'
import { lang, locale, tr } from '../js/config.mjs'
import { allTimePage, deskPreview, RANK_WINDOW, searchRankBatch, standing } from '../js/proof-rankings.mjs'
import './proof-rankings.css'

const board = '/?lang=' + lang + '&ranking=all_time#'
const fresh = 10000
const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format

export function refreshProofRankings(client) {
  // Never refetch the infinite leaderboard here. Refresh only the active
  // first-window reads, subject to the same cooldown as the home page.
  for (const queryKey of [overviewQuery(client).queryKey, ['proof-rankings']]) {
    client.refetchQueries({ queryKey, type: 'active', predicate: allowAutoRead }, { cancelRefetch: false })
  }
}

function RankResult({ result }) {
  if (result.status === 'ranked') {
    return (
      <span className="mpr-score">
        <strong>{tr('第 ' + format(result.rank) + ' 名', '#' + format(result.rank))}</strong>
        {result.points != null && <span>{format(result.points) + tr(' 分', ' pts')}</span>}
      </span>
    )
  }
  if (result.status === 'cluster') return tr('集群署名', 'Cluster attribution')
  if (result.status === 'not-found') return tr('本次未找到', 'Not found in this search')
  if (result.status === 'unranked') return tr('暂未上榜', 'Unranked')
  if (result.status === 'loading') return tr('正在读取…', 'Loading…')
  return tr('排名暂不可用', 'Rank unavailable')
}

function RankSearch({ scope, handle, first, own }) {
  const controller = useRef(null)
  const [progress, setProgress] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const current = progress || first

  useEffect(() => {
    const cancel = () => controller.current?.abort()
    window.addEventListener('pagehide', cancel)
    return () => {
      window.removeEventListener('pagehide', cancel)
      cancel()
    }
  }, [])

  // A cooldown expiring only restores the button. It never resumes a search.
  useEffect(() => {
    if (!error?.retryAt) return
    const timer = setTimeout(() => setError(null), Math.max(0, error.retryAt - Date.now()))
    return () => clearTimeout(timer)
  }, [error])

  async function search() {
    if (controller.current) {
      controller.current.abort()
      return
    }
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError(null)
    try {
      await searchRankBatch({
        scope,
        handle,
        from: current,
        signal: request.signal,
        read: fetchPublicJson,
        update: setProgress,
      })
    } catch (failure) {
      if (!request.signal.aborted) setError(failure)
    } finally {
      controller.current = null
      setBusy(false)
    }
  }

  if (current.status !== 'partial') return <RankResult result={current} />
  const label = busy
    ? tr('停止', 'Stop')
    : progress || error
      ? tr('继续查找', 'Continue')
      : own
        ? tr('查找我的名次', 'Find my rank')
        : tr('查找名次', 'Find rank')
  return (
    <span className="mpr-search">
      <span>{tr('已查 ', 'Checked ') + format(current.count) + ' / ' + format(current.total)}</span>
      <button type="button" onClick={search} disabled={Boolean(error?.retryAt) || error?.status === 410}>
        {label}
      </button>
      {error && (
        <span className="mpr-message">
          {error.retryAt
            ? tr('请求过于频繁，请稍后重试。', 'Rate limited. Try again later.')
            : tr('查找中断，请稍后重试。', 'Search interrupted. Try again later.')}
        </span>
      )}
    </span>
  )
}

const BoardEntry = memo(function BoardEntry({ scope, handle, own, seed, updatedAt, pending, failed }) {
  const site = scope === 'site'
  const preview = seed && standing(seed, handle)
  const readWindow =
    !pending && !failed && (!preview || (preview.status === 'partial' && preview.count < RANK_WINDOW))
  const windowQuery = useQuery({
    queryKey: ['proof-rankings', scope],
    queryFn: ({ signal }) => fetchPublicJson(allTimePage(scope), signal),
    enabled: readWindow,
    staleTime: fresh,
    ...publicReadPolicy,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
  const loading = pending || (readWindow && windowQuery.isPending)
  const first = loading
    ? { status: 'loading' }
    : failed || (readWindow && windowQuery.isError)
      ? { status: 'unknown' }
      : readWindow
        ? standing(windowQuery.data, handle)
        : preview
  const id = 'mpr-' + scope
  return (
    <div className="mpr-entry" role="group" aria-labelledby={id}>
      <a id={id} href={board + (site ? 'site-rankings' : 'rankings')}>
        {site ? tr('全站贡献榜', 'Site-wide leaderboard') : tr('本台贡献榜', 'Goldbach leaderboard')}
        <ArrowUpRight size={15} aria-hidden />
      </a>
      <div className="mpr-result" aria-live="polite">
        {first.status === 'partial' ? (
          <RankSearch
            key={readWindow ? 'window-' + windowQuery.dataUpdatedAt : 'seed-' + updatedAt}
            scope={scope}
            handle={handle}
            own={own}
            first={first}
          />
        ) : (
          <RankResult result={first} />
        )}
      </div>
    </div>
  )
})

export function ProofRankings({ handle, own }) {
  const client = useQueryClient()
  // Reuse the main Goldbach desk snapshot. Proof filters don't change which
  // board the home page calls "this desk". Never use the hourly rows.
  const overview = useQuery({
    ...overviewQuery(client),
    retry: false,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const desk = overview.data?.desk
  const seed = useMemo(() => deskPreview(desk), [desk])
  const site = client.getQueryState(['site-rankings', 'all_time'])
  const cached = site?.status === 'success' && !site.isInvalidated && Date.now() - site.dataUpdatedAt < fresh
  return (
    <section className="mp-rankings" aria-labelledby="mpr-title">
      <header>
        <h2 id="mpr-title">
          <Trophy size={17} aria-hidden />
          {own ? tr('我的排名', 'My rankings') : tr('公开排名', 'Public rankings')}
        </h2>
        <span>
          {tr('累计', 'All time')} · @{handle}
        </span>
      </header>
      <BoardEntry
        scope="desk"
        handle={handle}
        own={own}
        pending={overview.isPending}
        failed={overview.isError}
        seed={seed}
        updatedAt={overview.dataUpdatedAt}
      />
      <BoardEntry
        scope="site"
        handle={handle}
        own={own}
        seed={cached ? site.data?.pages?.[0] : undefined}
        updatedAt={site?.dataUpdatedAt}
      />
      <div className="mpr-entry">
        <a href={'/?lang=' + lang + '#donations'}>
          {tr('爱发电捐款榜', 'Afdian donations')}
          <ArrowUpRight size={15} aria-hidden />
        </a>
        <span>{tr('按昵称查看公开记录', 'Browse by nickname')}</span>
      </div>
    </section>
  )
}
