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

function ImportLine({ line }) {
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

export default function ProjectProgress({ data }) {
  const tasks = data.progress || []
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const visible = tasks.filter((task) =>
    [task.id, task.module, task.goal, ...(task.imports || [])].some((field) =>
      field?.toLowerCase().includes(needle),
    ),
  )
  const repo = 'https://github.com/' + data.repository
  return (
    <section className="project-progress">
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
          <p>
            {['done', 'ready', 'blocked', 'review'].map((state) => (
              <span key={state}>
                {labels[state]} <strong>{tasks.filter((t) => t.state === state).length}</strong>　
              </span>
            ))}
          </p>
          <input
            type="search"
            className="project-search"
            value={query}
            aria-label={tr('检索数学模块', 'Search mathematical modules')}
            placeholder={tr(
              '搜索模块名、任务编号、目标或 import 路径',
              'Search modules, tasks, goals or imports',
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
                  {labels[task.state]}
                </strong>
                {task.issue && <a href={repo + '/issues/' + task.issue}>Issue #{task.issue}</a>}
                {task.pr && <a href={repo + '/pull/' + task.pr}>PR #{task.pr}</a>}
              </div>
              <h3>{task.goal}</h3>
              <a href={task.source}>{task.location}</a>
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
              {task.state === 'done' && task.imports?.map((line) => <ImportLine line={line} key={line} />)}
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
