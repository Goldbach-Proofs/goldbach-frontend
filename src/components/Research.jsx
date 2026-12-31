import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react'
import { PAGE_SIZE, lang, locale, repository, strings, topic, tr } from '../js/config.mjs'
import {
  assigned,
  BATTLE_RARITIES,
  canClaim,
  challengeOnlySummary,
  gapStatus,
  hardFlagSummary,
  programOf,
} from '../js/tasks.mjs'
import { taskHref, reportLabel } from '../js/dom.mjs'
import { ModuleBoundary } from './ModuleBoundary'
import { libraryHash } from '../features/desks/workspace.mjs'
import { mainPrograms } from '../features/desks/profile'
import { localize } from '../js/overview.mjs'
import { useDebounced, useTaskPage } from '../hooks'
import { useListChange, useRetainedPage, useChangeMark } from '../features/desks/feedback'
import { BattleRatingChip } from './BattleRatingWidgets'
import { Badges, Verdict, TaskDialog } from './TaskDialog'
import { Failure, Formula, Loading, RunLink } from './Common'

const MapBoard = lazy(() => import('./ResearchMap'))

function LemmaRow({ gap, programs, openGap, stale }) {
  const mark = useChangeMark(
    JSON.stringify([gapStatus(gap).label, gap.latest?.run_id, gap.latest?.run_attempt, gap.latest?.verdict]),
  )
  const title = programs.get(programOf(gap, programs))
  return (
    <tr data-task-row={gap.id} ref={mark}>
      <td>
        <code className="statement-id">{gap.id}</code>
        <button
          className="statement-link"
          type="button"
          aria-haspopup="dialog"
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true })
            openGap(gap.id)
          }}
        >
          <Formula>{localize(gap.plain_statement, lang) || gap.id}</Formula>
        </button>
        <Badges gap={gap} inline />
        {reportLabel(gap) && <span className="row-context">{reportLabel(gap)}</span>}
        {Number.isSafeInteger(gap.points) && (
          <span className="row-context">
            {gap.points.toLocaleString(locale)} {strings.pointsUnit}
          </span>
        )}
        {title && <span className="row-context">{title}</span>}
      </td>
      <td>
        <Verdict gap={gap} />
        {!stale && gap.parallel === true && assigned(gap) && canClaim(gap) && (
          <span className="row-context parallel-claim">{tr('可并行领取', 'Parallel claims open')}</span>
        )}
      </td>
      <td>{gap.latest ? <RunLink run={gap.latest} label={strings.latestRun} /> : strings.noRun}</td>
    </tr>
  )
}

const states = {
  all: tr('全部', 'All'),
  proved: strings.proved,
  open: tr('未通过', 'Not verified'),
  target: tr('未证目标', 'Unproved targets'),
  progress: tr('处理中', 'In progress'),
  available: tr('可领取', 'Available'),
}

// The endpoint calls this parameter "program". Its values are route IDs.
function RouteFilter({ routes, programs, value, change }) {
  const known = routes.some(([, items]) => items.some((item) => item.id === value))
  return (
    <label className="route-field" htmlFor="lemma-route">
      <span>{tr('研究路线', 'Research route')}</span>
      <select id="lemma-route" value={value} onChange={(e) => change(e.target.value)}>
        <option value="">{tr('全部路线', 'All routes')}</option>
        {value && !known && <option value={value}>{value}</option>}
        {routes.map(([field, items]) => (
          <optgroup key={field} label={programs.get(field) ?? tr('其他方向', 'Other fields')}>
            {items.map(({ id, title, total }) => (
              <option key={id} value={id}>
                {title + ' · ' + total.toLocaleString(locale)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  )
}

export function LemmaTable({ programs, routes, filters, update, openGap, disclosure, standalone = false }) {
  const [expanded, setExpanded] = useState(standalone || location.hash === '#lemma-search')
  const stateFilter = useRef(null)
  const q = useDebounced(filters.q.trim().slice(0, 500))
  const waiting = q !== filters.q.trim()
  // Topic desks send an empty value to clear the filter. The library leaves it out.
  const program = routes ? filters.route || undefined : filters.program
  const rarity = filters.rarity
  const query = useTaskPage(
    {
      q,
      state: filters.state,
      page: filters.page,
      ...(program !== undefined && { program }),
      ...(rarity !== 'all' && { rarity }),
    },
    expanded && !waiting,
  )
  const data = useRetainedPage(
    waiting ? null : query.data,
    JSON.stringify([filters.state, program, rarity, filters.q]),
  )
  const list = useListChange(data?.page)
  const pendingPage = data && data.page !== filters.page
  const page = data?.page ?? filters.page
  const max = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE))
  const first = (page - 1) * PAGE_SIZE + 1
  const changePage = (page) => (page === filters.page && query.isError ? query.refetch() : update({ page }))
  const content = (
    <div className="desk">
      <div className="filters">
        <label className="search-field" htmlFor="lemma-search">
          <span>{tr('搜索引理', 'Search lemmas')}</span>
          <input
            id="lemma-search"
            type="search"
            spellCheck={false}
            value={filters.q}
            onChange={(e) => update({ q: e.target.value })}
            maxLength={500}
            placeholder={tr('引理编号、关键字或 Lean 命题', 'ID, keyword or Lean')}
          />
        </label>
        {routes && (
          <RouteFilter
            routes={routes}
            programs={programs}
            value={filters.route}
            change={(route) => update({ route })}
          />
        )}
        <label className="state-field" htmlFor="lemma-state">
          <span>{tr('证明状态', 'Proof status')}</span>
          <select
            id="lemma-state"
            ref={stateFilter}
            value={filters.state}
            onChange={(e) => update({ state: e.target.value })}
          >
            {Object.entries(states).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="rarity-field" htmlFor="lemma-rarity">
          <span>{tr('卡牌等级', 'Card tier')}</span>
          <select
            id="lemma-rarity"
            value={filters.rarity}
            onChange={(e) => update({ rarity: e.target.value })}
          >
            <option value="all">{tr('全部等级', 'All tiers')}</option>
            {BATTLE_RARITIES.map((tier) => (
              <option key={tier} value={tier}>
                {tier}
              </option>
            ))}
          </select>
        </label>
        {standalone && (
          <div className="library-count" role="status">
            {data
              ? tr(
                  '共 ' + data.total.toLocaleString(locale) + ' 条引理',
                  data.total.toLocaleString(locale) + ' results',
                )
              : waiting || query.isPending
                ? tr('正在查找…', 'Searching…')
                : '—'}
          </div>
        )}
      </div>
      {data?.gaps.length > 0 && query.isError && (
        <Failure
          query={query}
          text={
            pendingPage
              ? tr('翻页失败，仍显示上一页内容。', 'Page unavailable. Showing the previous results.')
              : strings.stale
          }
        />
      )}
      <table className="data-table lemma-table">
        <thead>
          <tr>
            <th scope="col">{tr('命题', 'Statement')}</th>
            <th scope="col">{tr('状态', 'Status')}</th>
            <th scope="col">{tr('证据', 'Evidence')}</th>
          </tr>
        </thead>
        <tbody ref={list} id="lemma-rows" aria-busy={waiting || query.isFetching}>
          {data?.gaps.length ? (
            data.gaps.map((gap) => (
              <LemmaRow
                key={gap.id}
                gap={gap}
                programs={programs}
                openGap={openGap}
                stale={query.isError || pendingPage}
              />
            ))
          ) : (
            <tr>
              <td colSpan="3" className="empty-state">
                {waiting || query.isPending ? (
                  <Loading fill="rows" />
                ) : query.isError ? (
                  <Failure query={query} />
                ) : filters.state === 'available' ? (
                  <>
                    {tr('没有符合条件的可领取题目。', 'No claimable tasks match these filters.')}{' '}
                    <button
                      className="button"
                      type="button"
                      onClick={() => {
                        update({ state: 'target' })
                        stateFilter.current.focus()
                      }}
                    >
                      {tr('查看未证目标', 'View unproved targets')}
                    </button>
                  </>
                ) : (
                  strings.empty
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <nav className="pagination" aria-label={tr('页码', 'Pages')}>
        <span id="lemma-page-range" role="status">
          {pendingPage && query.isFetching && (
            <span className="sr-only">{tr('正在加载目标页。', 'Loading requested page.')} </span>
          )}
          {data?.total ? strings.pageRange(first, first + data.gaps.length - 1, data.total) : ''}
        </span>
        <div className="page-controls">
          <button
            id="lemma-prev"
            type="button"
            disabled={page <= 1 || query.isFetching}
            onClick={() => changePage(page - 1)}
          >
            {tr('上一页', 'Previous')}
          </button>
          <label className="page-jump">
            <span className="sr-only">{tr('页码', 'Page')}</span>
            <select
              id="lemma-page"
              disabled={max === 1 || query.isFetching}
              value={page}
              onChange={(e) => changePage(Number(e.target.value))}
            >
              {Array.from({ length: max }, (_, i) => (
                <option value={i + 1} key={i}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          <button
            id="lemma-next"
            type="button"
            disabled={page >= max || query.isFetching}
            onClick={() => changePage(page + 1)}
          >
            {tr('下一页', 'Next')}
          </button>
        </div>
      </nav>
    </div>
  )
  if (standalone) return content
  return (
    <details
      className="desk-disclosure"
      open={expanded}
      ref={disclosure}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>{tr('展开全站引理总表', 'Browse all lemmas')}</summary>
      {content}
    </details>
  )
}

function RoutePanel({ id, title, panel, counts, openGap }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(1)
  const query = useTaskPage({ panel: id, page }, open)
  const data = query.data
  const busy = ['working', 'submitted', 'checking'].filter((key) => counts?.[key])
  return (
    <details
      className={'route-panel' + (busy.length ? ' route-active' : '')}
      id={'track-' + id}
      data-route-panel={id}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <Formula as="strong">{title}</Formula>
        <span className="route-meta">
          {panel?.meta} {panel?.total}
          {busy.map((key) => ' · ' + counts[key] + ' ' + strings.assignments[key])}
          {counts && ' · ' + (counts.proved ?? 0) + tr(' 已核验', ' verified')}
        </span>
      </summary>
      <Formula as="p">{panel?.description}</Formula>
      {panel?.feeds?.length > 0 && (
        <p>
          {tr('用于', 'Feeds into')}{' '}
          {panel.feeds.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}{' '}
            </a>
          ))}
        </p>
      )}
      <div className="roadmap-tasks">
        {open && data && query.isError && <Failure query={query} text={strings.stale} />}
        {open &&
          (query.isError && !data ? (
            <Failure query={query} />
          ) : !data ? (
            <Loading />
          ) : (
            <>
              {data.gaps.map((gap) => {
                const flag = hardFlagSummary(gap)
                const challenge = challengeOnlySummary(gap)
                return (
                  <a
                    key={gap.id}
                    href={taskHref(gap.id) + '#roadmap'}
                    data-roadmap-task={gap.id}
                    onClick={(e) => {
                      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault()
                        openGap(gap.id)
                      }
                    }}
                  >
                    <BattleRatingChip rating={gap.battle_rating} compact showPower={false} />{' '}
                    {challenge && (
                      <span className="challenge-only-chip" title={challenge.title}>
                        {challenge.badge}
                      </span>
                    )}{' '}
                    <Formula>{localize(gap.plain_statement, lang)}</Formula>
                    {flag && ' [' + flag.title + ' · ' + flag.reason + ']'}
                  </a>
                )
              })}
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => setPage(Math.max(1, data.page - 1))}
              >
                {tr('上一页', 'Previous')}
              </button>
              <button
                type="button"
                disabled={data.page * PAGE_SIZE >= data.total}
                onClick={() => setPage(data.page + 1)}
              >
                {tr('下一页', 'Next')}
              </button>
            </>
          ))}
      </div>
    </details>
  )
}

export function Research({ profile, query, map, children }) {
  const overview = query.data
  const [mapMode, setMapMode] = useState(null)
  const [selected, setSelected] = useState(() =>
    topic ? new URLSearchParams(location.search).get('lemma') : null,
  )
  const [filters, setFilters] = useState(() => ({
    q:
      topic && location.hash === '#lemma-search'
        ? (new URLSearchParams(location.search).get('q') || '').slice(0, 500)
        : '',
    state: 'all',
    rarity: 'all',
    program: '',
    page: 1,
  }))
  const disclosure = useRef(null)
  const programs = useMemo(() => {
    if (!topic) return mainPrograms
    if (profile.programs.size) return profile.programs
    return new Map(Object.keys(overview?.program_counts || {}).map((key) => [key, key]))
  }, [profile.programs, overview?.program_counts])
  const update = useCallback((changes) => setFilters((current) => ({ ...current, page: 1, ...changes })), [])
  if (filters.program && !programs.has(filters.program)) {
    setFilters({ ...filters, program: '', page: 1 })
  }
  const showMatches = useCallback(
    (q) => {
      if (!topic) {
        location.hash = libraryHash({ q })
        return
      }
      update({ program: '', q, state: 'all', rarity: 'all' })
      if (!disclosure.current) return
      disclosure.current.open = true
      disclosure.current.scrollIntoView({ block: 'start' })
    },
    [update],
  )
  return (
    <>
      <section className="section" id="lemmas" aria-labelledby="lemma-title">
        <div className="section-heading">
          <div>
            <h2 id="lemma-title">
              {topic
                ? profile.title + ' · ' + tr('研究地图', 'Research map')
                : tr('研究地图', 'Research map')}
            </h2>
            <p>
              {mapMode === 'classic'
                ? tr(
                    '选择路线卡片查看上下游关系，双击卡片或点「查看」进入引理列表。',
                    'Select a card to highlight related routes. Double-click it or choose View to open the lemma list.',
                  )
                : topic || (mapMode && mapMode !== 'atlas')
                  ? tr(
                      '选择一条路线，查看研究进展和引理的核验证据。',
                      'Choose a route to explore its progress and proof evidence.',
                    )
                  : tr(
                      '每个点是一条引理，光从前提流向结论。',
                      'Each dot is a lemma. Light flows from a premise to the lemmas that use it.',
                    )}
            </p>
          </div>
          {!topic && (
            <div className="heading-links">
              <a className="text-link" href={repository + '/blob/main/research/ROADMAP.md'}>
                {tr('查看完整路线', 'Read the full roadmap')} ↗
              </a>
            </div>
          )}
        </div>
        {profile.features.researchMap && (
          <ModuleBoundary version={overview?.tracks} retry={query.refetch}>
            {overview ? (
              <Suspense fallback={<Loading fill="space" />}>
                <MapBoard
                  mode={mapMode}
                  setMode={setMapMode}
                  overviewQuery={query}
                  profile={profile}
                  programs={programs}
                  program={filters.program}
                  select={(program) => update({ program })}
                  map={map}
                  openGap={setSelected}
                  showMatches={showMatches}
                />
              </Suspense>
            ) : query.isError ? (
              <Failure query={query} />
            ) : (
              <Loading fill="space" />
            )}
          </ModuleBoundary>
        )}
        {topic ? (
          <ModuleBoundary version={overview?.catalogue_revision}>
            <LemmaTable
              programs={programs}
              filters={filters}
              update={update}
              disclosure={disclosure}
              openGap={setSelected}
            />
          </ModuleBoundary>
        ) : (
          <a className="map-library-link" href="#library">
            {tr('在引理库查看全部命题', 'Browse all lemmas')} →
          </a>
        )}
      </section>
      <ModuleBoundary version={selected}>
        <TaskDialog id={selected} onClose={() => setSelected(null)} programs={programs} />
      </ModuleBoundary>
      {children}
      {topic && (
        <section className="section road-section" id="roadmap">
          <div className="section-heading">
            <div>
              <h2>{tr('研究路线', 'Research roadmap')}</h2>
            </div>
          </div>
          <div className="goldbach-tracks">
            <h3>{tr('按子命题领取', 'Choose a proof task')}</h3>
            {[...programs].map(([id, title]) => (
              <RoutePanel
                key={id}
                id={id}
                title={title}
                panel={profile.panels.get(id)}
                counts={overview?.panel_counts?.[id]}
                openGap={setSelected}
              />
            ))}
          </div>
        </section>
      )}
    </>
  )
}
