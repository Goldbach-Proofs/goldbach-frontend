import { useEffect, useRef, useState } from 'react'
import { Columns3, Copy, List, X } from 'lucide-react'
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
  if (task.state === 'ci') {
    if (task.kind === 'proposal') return tr('已批准 · 待上架', 'Approved · pending publication')
    if (!task.ci_job) return tr('已批准 · 等待自建 CI', 'Approved · awaiting CI')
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
      <a href={task.source}>{task.location}</a>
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

function TaskDialog({ task, data, setQuery, dismiss }) {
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
        <TaskDetail key={task.id} task={task} data={data} setQuery={setQuery} />
      </div>
    </dialog>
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
  const selected = tasks.find((task) => task.id === target)
  function dismiss() {
    setTarget('')
    history.replaceState(history.state, '', location.pathname + location.search + '#project-progress')
  }
  const needle = query.trim().toLowerCase()
  const visible = tasks.filter((task) =>
    [
      task.id,
      task.module,
      task.goal,
      task.architect,
      task.claimant,
      task.location,
      task.pr?.toString(),
      ...(task.reviewers || []),
      task.plan?.statement,
      ...(task.imports || []),
    ].some((field) => field?.toLowerCase().includes(needle)),
  )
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
          <div className="project-tools">
            <input
              type="search"
              className="project-search"
              value={query}
              aria-label={tr('检索数学模块', 'Search mathematical modules')}
              placeholder={tr(
                '搜索模块名、任务编号、签名、目标或 import 路径',
                'Search modules, tasks, signatures, goals or imports',
              )}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select
              aria-label={tr('筛选阶段', 'Filter by stage')}
              value={lane}
              onChange={(e) => setLane(e.target.value)}
            >
              <option value="">
                {tr('全部阶段', 'All stages')} · {visible.length}
              </option>
              {lanes.map(([key, title]) => (
                <option value={key} key={key}>
                  {title} · {visible.filter((t) => laneOf(t) === key).length}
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
          {!filtered.length ? (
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
                  const cards = filtered.filter((t) => laneOf(t) === key)
                  return (
                    <section key={key} className="project-lane" data-lane={key}>
                      <h3>
                        <i style={{ background: color }} />
                        {title}
                        <span>{cards.length}</span>
                      </h3>
                      <div className="project-cards">
                        {!cards.length && <span className="project-empty">{tr('暂无任务', 'No tasks')}</span>}
                        {cards.map((task) => (
                          <a className="project-card" key={task.id} href={'#' + task.id}>
                            <span>
                              <code>{task.id}</code>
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
                            <span className="project-card-meta">
                              {task.waiting.length
                                ? tr('等待 ', 'Waiting for ') + task.waiting.length + tr(' 项', '')
                                : statusOf(task)}
                              {(task.claimant || task.architect) && (
                                <small>{task.claimant || task.architect}</small>
                              )}
                            </span>
                          </a>
                        ))}
                      </div>
                    </section>
                  )
                })}
            </div>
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
          {board && selected && (
            <TaskDialog task={selected} data={data} setQuery={() => {}} dismiss={dismiss} />
          )}
        </>
      )}
    </section>
  )
}
