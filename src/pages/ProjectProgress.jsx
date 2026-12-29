import { useState } from 'react'
import { Copy } from 'lucide-react'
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

export default function ProjectProgress({ data }) {
  const tasks = data.progress || []
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const visible = tasks.filter((task) =>
    [task.id, task.module, task.goal, task.plan?.statement, ...(task.imports || [])].some((field) =>
      field?.toLowerCase().includes(needle),
    ),
  )
  const repo = 'https://github.com/' + data.repository
  return (
    <section className="project-progress" id="project-progress">
      <h2>{tr('形式化进度', 'Formalization progress')}</h2>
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
          {!visible.length && (
            <p role="status">{tr('没有匹配的任务或模块。', 'No matching tasks or modules.')}</p>
          )}
          {visible.map((task) => (
            <article id={task.id} key={task.id}>
              <div className="project-task-head">
                <code>{task.id}</code>
                {task.module && <code className="project-module">{task.module}</code>}
                <strong>
                  {task.kind === 'proposal' && tr('公告 · ', 'Proposal · ')}
                  {task.state === 'ci' && task.kind === 'implementation' && !task.ci_run
                    ? tr('已批准 · 等待 CI 启动', 'Approved · awaiting CI')
                    : labels[task.state]}
                </strong>
                {task.ci_run && <a href={repo + '/actions/runs/' + task.ci_run}>GitHub Actions ↗</a>}
                {task.issue && <a href={repo + '/issues/' + task.issue}>Issue #{task.issue}</a>}
                {task.pr && <a href={repo + '/pull/' + task.pr}>PR #{task.pr}</a>}
              </div>
              <h3>{task.goal}</h3>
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
                        if (query) {
                          setQuery('')
                          requestAnimationFrame(() => document.getElementById(d)?.scrollIntoView())
                        }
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
          ))}
        </>
      )}
    </section>
  )
}
