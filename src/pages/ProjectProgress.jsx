import { useEffect, useRef, useState } from 'react'
import { Columns3, Copy, List, X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { fetchPublicJson } from '../api/http.mjs'
import { tr } from '../js/config.mjs'

const labels = {
  blocked: tr('等待前置任务', 'Blocked'),
  ready: tr('可领取', 'Ready'),
  claimed: tr('已领取', 'Claimed'),
  review: tr('待审查', 'Needs review'),
  changes: tr('需修改', 'Changes requested'),
  outdated: tr('需重新提交', 'Resubmit'),
  ci: tr('核验中', 'Verifying'),
  verified: tr('待合入', 'Awaiting merge'),
  failed: tr('核验失败', 'Verification failed'),
  done: tr('已合入', 'Merged'),
}

function CopyLine({ line }) {
  const [feedback, setFeedback] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(line)
      setFeedback(tr('已复制', 'Copied'))
    } catch {
      setFeedback(tr('请手动复制', 'Copy manually'))
    }
  }
  return (
    <div className="project-import">
      <code>{line}</code>
      <button type="button" className="button" onClick={copy} aria-label={tr('复制 ', 'Copy ') + line}>
        <Copy size={15} /> <span aria-live="polite">{feedback || tr('复制', 'Copy')}</span>
      </button>
    </div>
  )
}

function TaskPlan({ plan }) {
  return (
    <div className="project-plan">
      <p>
        {tr('本次预估', 'Estimate')} · {plan.lean_lines} {tr('行 Lean', 'Lean lines')} · {plan.files}{' '}
        {tr('个文件', 'files')} · {plan.modules} {tr('个模块（含依赖）', 'modules incl. dependencies')} ·{' '}
        {tr('编译', 'Compile')} {plan.compile_minutes} {tr('分钟', 'min')} · {tr('可信回放', 'Replay')}{' '}
        {plan.replay_minutes} {tr('分钟', 'min')}
      </p>
      <details>
        <summary>
          {tr('目标签名、论文分析与全篇估算', 'Signatures, paper analysis and overall estimate')}
        </summary>
        <pre>{plan.statement}</pre>
        <strong>{tr('论文分析', 'Paper analysis')}</strong>
        <p>{plan.paper_analysis}</p>
        <strong>{tr('全篇估算', 'Overall estimate')}</strong>
        <p>{plan.paper_estimate}</p>
      </details>
    </div>
  )
}

const lanes = [
  ['proposal', tr('待审公告', 'Proposals'), '#9270bc'],
  ['blocked', tr('等待依赖', 'Blocked'), '#8b9089'],
  ['ready', tr('可领取', 'Ready'), '#358457'],
  ['work', tr('开发中', 'In progress'), '#b9802b'],
  ['review', tr('待审成果', 'In review'), '#4181a6'],
  ['ci', tr('CI 核验', 'CI checks'), '#6174b5'],
  ['done', tr('已完成', 'Done'), '#297664'],
]

function laneOf(task) {
  if (task.kind === 'proposal') return 'proposal'
  if (['changes', 'outdated', 'failed', 'claimed'].includes(task.state)) return 'work'
  if (task.state === 'verified') return 'ci'
  return task.state
}

function statusOf(task) {
  if (task.split_pr) return tr('拆单审查中', 'Split pending')
  if (task.children?.length && task.state === 'blocked') return tr('子任务进行中', 'Subtasks in progress')
  if (task.state === 'ci') {
    if (task.kind === 'proposal') return tr('已批准 · 待上架', 'Approved · pending publication')
    if (!task.ci_job && !task.has_job) return tr('已批准 · 等待自建 CI', 'Approved · awaiting CI')
    return (
      {
        queued: tr('自建 CI 排队中', 'Queued'),
        compiling: tr('Lean 编译中', 'Compiling Lean'),
        replaying: tr('可信回放中', 'Replaying'),
        retry: tr('等待重试', 'Retry pending'),
        waiting_for_main: tr('等待主分支同步', 'Syncing main'),
      }[task.ci_phase] || labels.ci
    )
  }
  return labels[task.state]
}

const corrections = {
  forbidden_token: tr(
    '核对受限关键字，包括 attribute、unsafe 和 axiom。',
    'Check for restricted keywords including attribute, unsafe and axiom.',
  ),
  disallowed_attribute: tr(
    '只允许 @[simp] 和 @[local simp]。',
    'Only @[simp] and @[local simp] are allowed.',
  ),
  body_import: tr(
    '请将 import 集中在文件头部，放在块注释和正文之前。',
    'Place imports together at the top, before block comments and declarations.',
  ),
  crlf_line_ending: tr('请将所有 Lean 文件保存为 LF 换行。', 'Save all Lean files with LF line endings.'),
  unknown_external_import: tr(
    '检查依赖模块名，确认前置成果已经合入。',
    'Check the import path and confirm the dependency has merged.',
  ),
}

function TaskDetail({ task, data, setQuery }) {
  const repo = 'https://github.com/' + data.repository
  return (
    <article id={task.id} key={task.id}>
      <div className="project-task-head">
        <code>{task.id}</code>
        {task.module && <code className="project-module">{task.module}</code>}
        <strong>
          {task.kind === 'proposal' && tr('公告 · ', 'Proposal · ')}
          {statusOf(task)}
        </strong>
        {task.proposal && (
          <a href={repo + '/pull/' + task.proposal}>
            {tr('公告', 'Proposal')} #{task.proposal}
          </a>
        )}
        {task.pr && <a href={repo + '/pull/' + task.pr}>PR #{task.pr}</a>}
      </div>
      <h3>{task.goal}</h3>
      <RewardLine task={task} />
      {task.development && task.reward?.pool !== 'development' && (
        <p>
          {tr('已锁定开发悬赏', 'Locked development reward')} · {task.development.points}
        </p>
      )}
      {(task.parent || task.split_parent) && (
        <p>
          {tr('父任务', 'Parent')}{' '}
          <a href={'#' + (task.parent || task.split_parent)}>{task.parent || task.split_parent}</a>
        </p>
      )}
      {task.split_pr && (
        <a href={repo + '/pull/' + task.split_pr}>
          {tr('拆单申请', 'Split proposal')} #{task.split_pr}
        </a>
      )}
      {task.children?.length > 0 && (
        <p>
          {tr('子任务', 'Subtasks')} · {task.children_done} / {task.children.length}{' '}
          {task.children.map((id) => (
            <a key={id} href={'#' + id}>
              {id}{' '}
            </a>
          ))}
        </p>
      )}
      {task.split_reason && (
        <section className="project-split">
          <strong>{tr('拆单申请', 'Split proposal')}</strong>
          <p>{task.split_reason}</p>
          <ol>
            {[...task.split_modules, tr('父单整合', 'Parent integration')].map((name, i) => (
              <li key={name}>
                {name} · {tr('权重', 'Weight')} {task.weights[i]}
              </li>
            ))}
          </ol>
        </section>
      )}
      {(task.state === 'ready' || (task.state === 'claimed' && !task.split_pr)) && data.intervals && (
        <details className="project-split">
          <summary>{tr('申请拆单', 'Propose a split')}</summary>
          <p>
            {tr(
              '由领取者运行以下命令，复制 split_template 到 path。填好首个子单、拆分原因、其他子单和分配权重，提交公告 PR 后用 project submit 登记。',
              'The claimant runs this command and copies split_template to path. Specify the first child, rationale, remaining children and weights. Open a proposal PR and register with project submit.',
            )}
          </p>
          <CopyLine line={'goldbach-cli project work ' + data.project} />
          <p>
            {tr(
              '另一账号批准并合入后，子单可分别领取。全部通过自建 CI 并合入后，再领取父单，证明原始命题。',
              'After independent approval and merge, claim children separately. When they pass self-hosted CI and merge, reclaim the parent to prove the original statement.',
            )}
          </p>
        </details>
      )}
      <p className="project-people">
        {task.architect && (
          <span>
            {tr('架构', 'Architect')} · {task.architect}
          </span>
        )}
        {task.claimant && (
          <span>
            {tr('开发', 'Developer')} · {task.claimant}
          </span>
        )}
        {!!task.reviewers?.length && (
          <span>
            {tr('审查', 'Review')} · {task.reviewers.join(', ')}
          </span>
        )}
      </p>
      {task.ci_job && (
        <details>
          <summary>{tr('自建 CI 作业', 'Our Goldbach CI job')}</summary>
          <code>{task.ci_job}</code>
        </details>
      )}
      {task.reason && (
        <p>
          {tr('原因', 'Reason')} · <code>{task.reason}</code>{' '}
          {Object.hasOwn(corrections, task.reason) && corrections[task.reason]}
          {task.state === 'failed' &&
            tr(
              ' 修正后请推送新提交，重新登记并接受独立审查。',
              ' Push a corrected commit, register the PR again and request a new independent review.',
            )}
        </p>
      )}
      <a href={task.reference_url || task.source}>{task.location}</a>
      {task.archived && data.roadmap && <p className="project-notice">{data.roadmap.transition}</p>}
      {task.plan && <TaskPlan plan={task.plan} />}
      {task.dependencies.length > 0 && (
        <p>
          {tr('依赖', 'Requires')}{' '}
          {task.dependencies.map((d) => (
            <a
              key={d}
              href={'#' + d}
              onClick={() => {
                setQuery('')
                requestAnimationFrame(() => document.getElementById(d)?.scrollIntoView())
              }}
            >
              {d} {task.waiting.includes(d) ? tr('未合入', 'Pending') : '✓'}{' '}
            </a>
          ))}
        </p>
      )}
      {task.state === 'ready' && data.phase === 'active' && (
        <CopyLine line={'goldbach-cli project claim ' + data.project + ' ' + task.id} />
      )}
      {task.report && (
        <details className="project-report">
          <summary>{tr('开发者完成报告', 'Developer completion report')}</summary>
          <pre>{task.report}</pre>
        </details>
      )}
      {task.state === 'done' && task.imports?.map((line) => <CopyLine line={line} key={line} />)}
      <details>
        <summary>{tr('验收条件与成果', 'Acceptance criteria and files')}</summary>
        <p>{task.acceptance}</p>
        {task.files?.map((file) => (
          <a key={file} className="project-source" href={repo + '/blob/main/' + file}>
            {file}
          </a>
        ))}
      </details>
    </article>
  )
}

function TaskDialog({ task, data, setQuery, dismiss, request }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    ref.current.scrollTop = 0
  }, [task.id])
  return (
    <dialog
      ref={ref}
      className="project-dialog"
      aria-label={task.id}
      onCancel={dismiss}
      onClick={(event) => {
        if (event.target === ref.current) dismiss()
      }}
    >
      <div>
        <button
          className="button project-close"
          type="button"
          aria-label={tr('关闭', 'Close')}
          onClick={dismiss}
        >
          <X size={18} />
        </button>
        {request ? (
          <RequestState request={request} />
        ) : (
          <TaskDetail key={task.id} task={task} data={data} setQuery={setQuery} />
        )}
      </div>
    </dialog>
  )
}

const pools = {
  proposal: tr('公告审查', 'Proposal review'),
  development: tr('开发证明', 'Development'),
  review: tr('成果审查', 'Proof review'),
}

function Reward({ clock, compact = false }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    setElapsed(0)
    if (!clock.step) return
    const start = Date.now()
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 15000)
    return () => clearInterval(timer)
  }, [clock])
  const { points, seconds, step, pool } = clock
  const value = points + (step ? Math.floor(((seconds % step) + elapsed) / step) : 0)
  return (
    <span className="project-bounty">
      <b>
        {value}
        {tr(' 分', ' pts')}
      </b>
      {!compact && (
        <small>
          {pool !== 'development'
            ? tr('审查', 'Review')
            : step
              ? tr('开发', 'Dev')
              : tr('开发暂停计时', 'Dev paused')}{' '}
          · {Math.floor((seconds + elapsed) / 60)}
          {tr(' 分钟', ' min')}
        </small>
      )}
    </span>
  )
}

function RewardLine({ task }) {
  if (!task.reward && task.earned == null && !task.split_parent) return null
  return (
    <span className="project-reward-line">
      {task.reward && <Reward clock={task.reward} />}
      {task.earned != null && (
        <small>
          {tr('开发所得', 'Earned')} · {task.earned}
        </small>
      )}
      {task.blocking > 0 && (
        <small>
          {tr('阻塞', 'Blocks')} {task.blocking}
        </small>
      )}
      {task.split_parent && (
        <small>
          {tr('拆单', 'Split')} · {task.split_parent}
        </small>
      )}
      {task.parent && <small>↑ {task.parent}</small>}
      {task.child_count > 0 && (
        <small>
          {tr('子单', 'Children')} {task.children_done}/{task.child_count}
        </small>
      )}
    </span>
  )
}

function Highlights({ data }) {
  return (
    <div className="project-highlights" aria-label={tr('当前最高悬赏', 'Highest rewards')}>
      {Object.entries(pools).map(([key, title]) => {
        const clock = data.board.maxima[key]
        const content = (
          <>
            <span>
              {title} · {tr('每', 'Every ')}
              {data.intervals[key === 'development' ? key : 'review'] / 60}
              {tr(' 分钟 +1', ' min +1')}
            </span>
            {clock ? (
              <span>
                <Reward clock={clock} compact />
                <code>{clock.id} ↗</code>
              </span>
            ) : (
              <small>{tr('暂无待办', 'Queue clear')}</small>
            )}
          </>
        )
        return clock ? (
          <a key={key} href={'#' + clock.id}>
            {content}
          </a>
        ) : (
          <div key={key}>{content}</div>
        )
      })}
    </div>
  )
}

function TaskCard({ task }) {
  return (
    <a className="project-card" key={task.id} href={'#' + task.id}>
      <span>
        <code>{task.id}</code>
        {task.paper_id && (
          <small title={task.paper_id}>{task.paper_id.match(/v\d+$/)?.[0] || task.paper_id}</small>
        )}
        {task.pr && <small>#{task.pr}</small>}
      </span>
      <strong>
        {(task.module || task.id).split(/(?<=[a-z])(?=[A-Z])/).map((word, i) => (
          <span key={i}>
            {i > 0 && <wbr />}
            {word}
          </span>
        ))}
      </strong>
      <span className="project-goal">{task.goal}</span>
      <RewardLine task={task} />
      <span className="project-card-meta">
        {(task.waiting_count ?? task.waiting?.length)
          ? tr('等待 ', 'Waiting for ') + (task.waiting_count ?? task.waiting?.length) + tr(' 项', '')
          : statusOf(task)}
        {(task.claimant || task.architect) && <small>{task.claimant || task.architect}</small>}
      </span>
    </a>
  )
}

function usePage(project, params, enabled) {
  const query = new URLSearchParams(params).toString()
  return useQuery({
    queryKey: ['project-page', project, query],
    queryFn: ({ signal }) =>
      fetchPublicJson('/api/v1/projects/' + encodeURIComponent(project) + '?' + query, signal),
    enabled,
    staleTime: 30000,
    gcTime: 120000,
    retry: 1,
    refetchInterval: params.view === 'task' ? false : 120000,
  })
}

function Pager({ current, pages, onPage, label }) {
  if (pages < 2) return null
  return (
    <nav className="project-pager" aria-label={label}>
      <button
        type="button"
        aria-label={label + ' · ' + tr('上一页', 'Previous page')}
        disabled={current <= 1}
        onClick={() => onPage(current - 1)}
      >
        ←
      </button>
      <span aria-live="polite">
        {current} / {pages}
      </span>
      <button
        type="button"
        aria-label={label + ' · ' + tr('下一页', 'Next page')}
        disabled={current >= pages}
        onClick={() => onPage(current + 1)}
      >
        →
      </button>
    </nav>
  )
}

function RequestState({ request }) {
  return request.isError ? (
    <button className="button" type="button" onClick={() => request.refetch()}>
      {tr('加载失败，重试', 'Failed to load. Retry')}
    </button>
  ) : (
    <p role="status">{tr('正在加载…', 'Loading…')}</p>
  )
}

function Column({ data, stage, title, color, query, sort, initial, count }) {
  const [page, setPage] = useState(1)
  const ref = useRef(null)
  const pages = Math.max(1, Math.ceil(count / (data.board?.column_size || Math.max(1, count))))
  const current = Math.min(page, pages)
  const request = usePage(
    data.project,
    { view: 'lane', lane: stage, page: current, q: query, sort },
    current > 1,
  )
  const cards = current === 1 ? initial : request.data?.progress
  return (
    <section className="project-lane" data-lane={stage}>
      <h3>
        <i style={{ background: color }} />
        {title}
        <span>{count}</span>
      </h3>
      <div ref={ref} className="project-cards">
        {!cards ? (
          <RequestState request={request} />
        ) : !cards.length ? (
          <span className="project-empty">{tr('暂无任务', 'No tasks')}</span>
        ) : (
          cards.map((task) => <TaskCard key={task.id} task={task} />)
        )}
      </div>
      <Pager
        label={title}
        pages={current === 1 ? pages : (request.data?.board.pages ?? pages)}
        current={current === 1 ? current : (request.data?.board.page ?? current)}
        onPage={(next) => {
          setPage(next)
          ref.current.scrollTop = 0
        }}
      />
    </section>
  )
}

function TaskList({ request, setPage }) {
  if (!request.data) return <RequestState request={request} />
  const { progress, board } = request.data
  return (
    <>
      <div className="project-rows">
        {progress.map((task) => (
          <TaskCard key={task.id} task={task} />
        ))}
      </div>
      <Pager
        current={board.page}
        pages={board.pages}
        label={tr('任务列表', 'Task list')}
        onPage={(next) => {
          setPage(next)
          document.querySelector('.project-tools')?.scrollIntoView({ block: 'center' })
        }}
      />
    </>
  )
}

export default function ProjectProgress({ data }) {
  const tasks = data.progress || []
  const [query, setQuery] = useState('')
  const [board, setBoard] = useState(true)
  const [lane, setLane] = useState('')
  const [target, setTarget] = useState(() => location.hash.slice(1))
  useEffect(() => {
    function update() {
      setTarget(location.hash.slice(1))
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  const paged = Boolean(data.board)
  const [search, setSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])
  const [sort, setSort] = useState('default')
  const [pagination, setPagination] = useState(null)
  const page = pagination?.lane === lane && pagination?.search === search ? pagination.page : 1
  const searching = paged && (!board || Boolean(search) || sort !== 'default')
  const columns = usePage(
    data.project,
    board ? { view: 'columns', q: search, sort } : { view: 'list', q: search, lane, page, sort },
    searching,
  )
  const opening = paged && /^T[0-9]{6,12}$/.test(target)
  const detail = usePage(data.project, { view: 'task', id: target }, opening)
  const selected = paged ? detail.data?.task : tasks.find((task) => task.id === target)
  const info = searching ? columns.data?.board : data.board
  function dismiss() {
    setTarget('')
    history.replaceState(history.state, '', location.pathname + location.search + '#project-progress')
  }
  const needle = query.trim().toLowerCase()
  const visible = paged
    ? searching
      ? columns.data?.progress || []
      : tasks
    : tasks.filter((task) =>
        [
          task.id,
          task.module,
          task.goal,
          task.architect,
          task.claimant,
          task.location,
          task.paper_id,
          task.pr?.toString(),
          ...(task.reviewers || []),
          task.plan?.statement,
          ...(task.imports || []),
        ].some((field) => field?.toLowerCase().includes(needle)),
      )
  const countOf = (key) => info?.counts[key] ?? visible.filter((t) => laneOf(t) === key).length
  const filtered = lane ? visible.filter((t) => laneOf(t) === lane) : visible
  return (
    <section className="project-progress" id="project-progress">
      <h2>{tr('任务看板', 'Task board')}</h2>
      {!tasks.length ? (
        <>
          <p>
            {tr(
              '尚无工程任务公告。首批公告应明确论文中的对象、统一定义和最终命题。后续任务只有在全部前置成果合入后才开放领取。',
              'No proposals yet. Start by agreeing on the objects, shared definitions and target statement. Each task opens when all its prerequisites have merged.',
            )}
          </p>
          <ol className="project-steps">
            {[
              tr('统一定义', 'Shared definitions'),
              tr('基础引理', 'Foundations'),
              tr('分支证明', 'Intermediate results'),
              tr('主定理', 'Main theorem'),
            ].map((stage) => (
              <li key={stage}>{stage}</li>
            ))}
          </ol>
        </>
      ) : (
        <>
          {data.board?.maxima && data.intervals && <Highlights data={data} />}
          <div className="project-tools">
            <input
              type="search"
              className="project-search"
              maxLength={160}
              value={query}
              aria-label={tr('检索数学模块', 'Search mathematical modules')}
              placeholder={tr(
                '搜索模块名、任务编号、签名、目标或 import 路径',
                'Search modules, tasks, signatures, goals or imports',
              )}
              onChange={(event) => setQuery(event.target.value)}
            />
            {paged && data.intervals && (
              <select
                aria-label={tr('任务排序', 'Sort tasks')}
                value={sort}
                onChange={(e) => {
                  setPagination(null)
                  setSort(e.target.value)
                }}
              >
                <option value="default">{tr('默认顺序', 'Default order')}</option>
                <option value="points">{tr('悬赏最高', 'Highest reward')}</option>
                <option value="blocking">{tr('阻塞下游最多', 'Most blocked downstream')}</option>
                <option value="waiting">{tr('等待最久', 'Longest wait')}</option>
                <option value="newest">{tr('最新发布', 'Newest')}</option>
              </select>
            )}
            <select
              aria-label={tr('筛选阶段', 'Filter by stage')}
              value={lane}
              onChange={(e) => setLane(e.target.value)}
            >
              <option value="">
                {tr('全部阶段', 'All stages')} · {info?.total ?? visible.length}
              </option>
              {lanes.map(([key, title]) => (
                <option value={key} key={key}>
                  {title} · {countOf(key)}
                </option>
              ))}
            </select>
            <div className="project-modes">
              <button type="button" aria-pressed={board} onClick={() => setBoard(true)}>
                <Columns3 size={16} />
                {tr('看板', 'Board')}
              </button>
              <button type="button" aria-pressed={!board} onClick={() => setBoard(false)}>
                <List size={16} />
                {tr('列表', 'List')}
              </button>
            </div>
          </div>
          {searching && !columns.data ? (
            <RequestState request={columns} />
          ) : !filtered.length ? (
            <p role="status">{tr('当前筛选条件下没有任务。', 'No tasks match these filters.')}</p>
          ) : board ? (
            <div
              className="project-columns"
              tabIndex={0}
              role="region"
              aria-label={tr('任务阶段', 'Task stages')}
            >
              {lanes
                .filter(([k]) => !lane || k === lane)
                .map(([key, title, color]) => {
                  return (
                    <Column
                      key={key + ':' + search + ':' + sort}
                      sort={sort}
                      data={data}
                      stage={key}
                      title={title}
                      color={color}
                      query={search}
                      initial={filtered.filter((t) => laneOf(t) === key)}
                      count={countOf(key)}
                    />
                  )
                })}
            </div>
          ) : paged ? (
            <TaskList request={columns} setPage={(next) => setPagination({ lane, search, page: next })} />
          ) : (
            filtered.map((task) => (
              <TaskDetail
                key={task.id}
                task={task}
                data={data}
                setQuery={() => {
                  setQuery('')
                  setLane('')
                }}
              />
            ))
          )}
          {opening && !selected && (
            <TaskDialog task={{ id: target }} data={data} dismiss={dismiss} request={detail} />
          )}
          {(paged || board) && selected && (
            <TaskDialog task={selected} data={data} setQuery={() => {}} dismiss={dismiss} />
          )}
        </>
      )}
    </section>
  )
}
