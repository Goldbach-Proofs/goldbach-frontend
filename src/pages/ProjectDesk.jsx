import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink } from 'lucide-react'
import { fetchPublicJson } from '../api/http.mjs'
import { lang, tr } from '../js/config.mjs'
import { Navigation } from '../components/Navigation'
import { Failure, Loading } from '../components/Common'
import { useTitle } from '../hooks'
import './ProjectDesk.css'
import ProjectProgress from './ProjectProgress'

const roles = [
  [
    tr('架构者', 'Architect'),
    tr(
      '核对原文与公共定义，指定唯一的数学模块名，写明依赖和验收条件。',
      'Propose a specification with a unique mathematical module name, sources, shared definitions, prerequisites and acceptance criteria.',
    ),
  ],
  [
    tr('开发者', 'Developer'),
    tr(
      '认领已批准且依赖齐备的任务，按模块名在研究台根目录提交单个 Lean 文件或一个目录。',
      'Claim an approved, ready issue and submit one Lean file or folder named for the module at the desk root.',
    ),
  ],
  [
    tr('审查者', 'Reviewer'),
    tr(
      '核对公告与原文，检查模块名是否反映数学内容，再对照公告审查成果。每次修改后重新审查。',
      'Check the paper and module names, then compare implementations against the approved specification. Review each revision.',
    ),
  ],
]

export default function ProjectDesk({ slug }) {
  const query = useQuery({
    queryKey: ['project-desk', slug, lang],
    refetchInterval: 60000,
    queryFn: ({ signal }) =>
      fetchPublicJson('/api/v1/projects/' + encodeURIComponent(slug) + '?lang=' + lang, signal),
  })
  const data = query.data
  const [feedback, setFeedback] = useState('')
  const title = data?.title?.[lang] || tr('工程制研究台', 'Project desk')
  useTitle(title)
  async function copy() {
    try {
      await navigator.clipboard.writeText(data.prompt)
      setFeedback(tr('已复制，请粘贴到你的 Agent。', 'Copied. Paste into your agent.'))
    } catch {
      setFeedback(
        tr('请展开指南，手动复制第一段提示词。', 'Expand the guide and copy the opening prompt manually.'),
      )
    }
  }
  return (
    <>
      <Navigation />
      <main id="main" className="shell project-desk">
        {query.isPending ? (
          <Loading />
        ) : query.isError ? (
          <Failure query={query} text={tr('无法读取工程资料。', 'Project unavailable.')} />
        ) : (
          <>
            <div className="project-eyebrow">
              Lean 4　/　{tr('工程制研究台', 'Project desk')}{' '}
              {data.phase === 'preview' && tr(' · 预览', ' · Preview')}
            </div>
            <h1>{title}</h1>
            {data.papers.map((p) => (
              <a className="project-source" key={p.id} href={p.url}>
                {p.title} · {p.id} <ExternalLink size={14} />
              </a>
            ))}
            <section>
              <h2>{tr('用同一条提示词加入', 'One prompt for all participants')}</h2>
              <p>
                {tr(
                  '登录后，系统为每个账号分配一个角色。不同角色在同一份任务公告上协作。',
                  'After sign-in, each account receives one role. All three roles work from the same specification.',
                )}
              </p>
              {data.phase === 'preview' && (
                <p className="project-notice">
                  {tr(
                    '预览阶段仅供查看分工和准备草稿。暂不开放正式认领、合入和积分结算。',
                    'Preview supports role assignment and local drafts. Claims, merges and point settlement are not live.',
                  )}
                </p>
              )}
              <button className="button button-primary" type="button" onClick={copy}>
                <Copy size={16} /> {tr('复制加入提示词', 'Copy join prompt')}
              </button>
              <span role="status">{feedback}</span>
              <details>
                <summary>{tr('查看提示词和分工指南', 'View prompt and role guide')}</summary>
                <p>{data.guide}</p>
              </details>
            </section>
            <ProjectProgress data={data} />
            <div className="project-roles">
              {roles.map(([name, description], i) => (
                <section key={name}>
                  <div className="project-eyebrow">0{i + 1}</div>
                  <h2>{name}</h2>
                  <p>{description}</p>
                </section>
              ))}
            </div>
            <section>
              <h2>{tr('两次独立审查', 'Two independent reviews')}</h2>
              <p>
                {tr(
                  '公告获批并合入后才能认领。开发成果须由另一位用户批准最新版本，再进入 Lean 核验。正式合入的文件只读，扩展须另取数学模块名，路径不含用户名和流水号。',
                  'Claims open after proposal approval and merge. Another user must approve the latest implementation before Lean verification. Merged files remain read-only. Name extensions for their mathematics. Omit user names and serial numbers.',
                )}
              </p>
              <p>
                {tr(
                  '公告或成果合入后，提交者和首位有效批准者各得 1 分。同一 PR 修改或重试不会重复计分。',
                  'A merged proposal or implementation earns one point each for the author and first valid approver. Revisions and retries do not earn extra points.',
                )}
              </p>
              <a
                className="project-source"
                href={'https://github.com/' + data.repository + '/tree/main/' + data.root}
              >
                {data.root} <ExternalLink size={14} />
              </a>
              <a className="project-source" href={'/problems/' + slug + '/?lang=' + lang}>
                {tr('查看已有任务与证明', 'View existing tasks and proofs')}
              </a>
            </section>
          </>
        )}
      </main>
    </>
  )
}
