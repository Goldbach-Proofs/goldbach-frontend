import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink } from 'lucide-react'
import { fetchPublicJson } from '../api/http.mjs'
import { lang, tr, topic as slug } from '../js/config.mjs'
import { Navigation } from '../components/Navigation'
import { Failure, Formula, Loading } from '../components/Common'
import { useInitialAnchor, useOverview, useTitle } from '../hooks'
import { DeskTitle } from '../features/desks/DeskTitle'
import { useDesk } from '../features/desks/useDesk'
import { DeskBoards, DeskFooter } from '../components/DeskBoards'
import { CreditsLine, CommunityBand, CommunityRail } from '../components/WebContent'
import { initClickTracker, initDesktopChrome } from '../js/chrome.mjs'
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

export default function ProjectDesk() {
  const query = useQuery({
    queryKey: ['project-desk', slug, lang],
    refetchInterval: 60000,
    queryFn: ({ signal }) =>
      fetchPublicJson('/api/v1/projects/' + encodeURIComponent(slug) + '?lang=' + lang, signal),
  })
  const data = query.data
  const title = data?.title?.[lang] || tr('工程制研究台', 'Project desk')
  useTitle(title)
  if (!data || query.error?.status === 404)
    return (
      <>
        <Navigation />
        <main id="main" className="shell page-state">
          {query.isPending ? (
            <Loading />
          ) : (
            <Failure query={query} text={tr('无法读取工程资料。', 'Project unavailable.')} />
          )}
        </main>
      </>
    )
  return <ProjectBoard data={data} title={title} query={query} />
}

const scoring = tr(
  '本台榜单计入已有证明和工程协作积分。每份公告或成果合入后，作者和首位有效批准者各得 1 分。同一 PR 不重复计分。',
  'This desk counts proof and project contributions together. The author and first valid approver each earn one point per merged proposal or implementation.',
)

function ProjectBoard({ data, title, query }) {
  const { site, profile } = useDesk()
  const overview = useOverview()
  const [feedback, setFeedback] = useState('')
  const tasks = data.progress || []
  const count = (state) => tasks.filter((t) => t.state === state).length
  const merged = count('done')
  const published = tasks.filter((t) => t.issue).length
  const review = tasks.find((t) => t.state === 'review')
  const discussion = data.discussion
  useInitialAnchor(!site.isPending && !overview.isPending)
  useEffect(() => {
    initDesktopChrome(() => {})
    initClickTracker()
    import('../js/share-card.js').then(({ initShareCard }) => initShareCard())
  }, [])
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
      <Navigation topicDesk={profile} />
      <div className="status-bar">
        <nav
          className="shell status-bar-inner project-nav"
          aria-label={tr('工程台导航', 'Project navigation')}
        >
          <a className="status-verdict" href="#project-progress">
            <i className="status-dot" aria-hidden="true" />
            <strong>{tr('工程制研究台', 'Project desk')}</strong>
            <span>{data.phase === 'preview' ? tr('预览', 'Preview') : 'Lean 4'}</span>
          </a>
          <div>
            <a href="#project-progress">{tr('形式化进度', 'Progress')}</a>
            {profile.features.rankings && (
              <>
                <a href="#rankings">{tr('本台贡献榜', 'Desk leaderboard')}</a>
                <a href="#site-rankings">{tr('全站贡献榜', 'Site-wide leaderboard')}</a>
              </>
            )}
            {site.data?.donations && <a href="#donations">{tr('爱发电捐赠榜', 'Afdian donations')}</a>}
            <a href="#contribute">{tr('参与指南', 'Guide')}</a>
          </div>
        </nav>
      </div>
      <main id="main" className="shell project-desk">
        <section className="hero" aria-labelledby="page-title">
          <div className="hero-copy">
            <div className="hero-lead-bar">
              <CreditsLine credits={site.data?.credits} />
            </div>
            <h1 id="page-title">
              <DeskTitle title={title} />
            </h1>
            {profile.question && (
              <Formula as="p" className="hero-question">
                {profile.question}
              </Formula>
            )}
            <p className="hero-description">
              {tr(
                '每个账号都可以兼任架构者、开发者和审查者。你可以提出任务、认领开发，也可以审查其他人的 PR。',
                'Every account can act as architect, developer and reviewer. Propose tasks, claim work and review other people’s PRs.',
              )}
            </p>
            {data.papers.map((p) => (
              <a className="project-source" key={p.id} href={p.url}>
                {p.title} · {p.id} <ExternalLink size={14} />
              </a>
            ))}
            {data.phase === 'preview' && (
              <p className="project-notice">
                {tr(
                  '预览阶段可阅读协作指南和准备草稿。暂不开放正式认领、合入和积分结算。',
                  'Preview supports reading the guide and drafting locally. Claims, merges and point settlement are not live.',
                )}
              </p>
            )}
            <div className="hero-links" id="join">
              <button className="button button-primary" type="button" onClick={copy}>
                <Copy size={16} />
                {tr('复制加入提示词', 'Copy join prompt')}
              </button>
              <a className="text-link hero-activity-link" href="#project-progress">
                {tr('查看形式化进度', 'Explore tasks')} →
              </a>
            </div>
            <span className="join-feedback" role="status">
              {feedback}
            </span>
            <details className="project-guide">
              <summary>{tr('查看提示词和协作指南', 'View prompt and collaboration guide')}</summary>
              <p>{data.guide}</p>
            </details>
            {query.isError && (
              <Failure
                query={query}
                text={tr(
                  '刷新失败，当前显示上次加载的内容。',
                  'Refresh failed. Showing previously loaded tasks.',
                )}
              />
            )}
          </div>
          <aside className="target-card" aria-labelledby="target-title">
            <header className="target-header">
              <h2 id="target-title">{tr('研究目标', 'Research goal')}</h2>
              <a href={'https://github.com/' + data.repository + '/tree/main/' + data.root}>
                {tr('Lean 源码', 'Lean source')} ↗
              </a>
            </header>
            {profile.formula ? (
              <Formula whole inline={false} as="div" className="target-figure topic-formula">
                {profile.formula}
              </Formula>
            ) : (
              <div className="target-figure project-target">{data.papers[0]?.title || title}</div>
            )}
            <div className="target-progress" data-empty={published > 0 && merged === 0 ? '' : undefined}>
              <div>
                <label htmlFor="proof-progress">
                  {published
                    ? tr('已合入成果 / 已上架任务', 'Merged implementations / Published tasks')
                    : tr('工程任务进度', 'Project progress')}
                </label>
                <output id="proof-progress-caption">
                  {published
                    ? merged + ' / ' + published
                    : tr('等待首份公告上架', 'Awaiting first published task')}
                </output>
              </div>
              <progress id="proof-progress" max={published || 1} value={merged} />
            </div>
          </aside>
        </section>
        <div className="desk-dashboard" id="research-overview">
          <dl className="metrics">
            {[
              [count('review'), tr('待审查 PR', 'PRs to review')],
              [count('ready'), tr('可领取任务', 'Ready to claim')],
              [count('claimed'), tr('开发中', 'In development')],
              [merged, tr('已合入成果', 'Merged implementations')],
            ].map(([n, label]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className={n === 0 ? 'is-zero' : ''}>{n}</dd>
              </div>
            ))}
          </dl>
          <div className="research-brief">
            <section className="frontier-feed">
              <h2>
                <i className="live-light" aria-hidden="true" />
                {tr('研究现场', 'Research in progress')}
              </h2>
              {review ? (
                <>
                  <p>
                    {tr('待审查', 'Awaiting review')} · <code>{review.module || review.id}</code>
                  </p>
                  <a href={'https://github.com/' + data.repository + '/pull/' + review.pr}>
                    {tr('查看', 'View')} PR #{review.pr} ↗
                  </a>
                </>
              ) : (
                <p>{tr('暂无待审查的 PR。', 'No PRs awaiting review.')}</p>
              )}
              <a className="project-source" href={'/problems/' + slug + '/?lang=' + lang}>
                {tr('查看已有任务与证明', 'View existing tasks and proofs')} →
              </a>
            </section>
            <section className="method-note" id="community">
              {discussion ? (
                <div className="project-discussion">
                  <h2>
                    <a href={discussion.url}>
                      {tr('GitHub 协作讨论', 'GitHub Discussions')} <ExternalLink size={14} />
                    </a>
                  </h2>
                  <p>
                    {tr(
                      '另开专题请同时添加两个标签。没有标签权限时可直接回复主帖。',
                      'Use both labels for new topics. If you cannot set labels, reply in the main thread.',
                    )}
                  </p>
                  <div className="project-labels">
                    <code>{discussion.desk_label}</code>
                    <code>{discussion.type_label}</code>
                  </div>
                </div>
              ) : (
                <>
                  <h2>{tr('项目仓库', 'Project repository')}</h2>
                  <a href={'https://github.com/' + data.repository}>{data.repository}</a>
                </>
              )}
            </section>
            <aside className="method-note">
              <h2>{tr('独立审查', 'Independent review')}</h2>
              <p>
                {tr(
                  '每份公告和成果都须由至少一个其他已加入账号在 GitHub 批准最新提交。不能自审，讨论区留言不能代替批准。',
                  'At least one other project member must approve the latest commit of each PR on GitHub. Self-reviews and discussion comments do not count.',
                )}
              </p>
              <a href="#contribute">{tr('参与指南', 'Participation guide')} →</a>
            </aside>
          </div>
          <CommunityRail site={site.data} />
        </div>
        <DeskBoards
          profile={{ ...profile, prompt: data.prompt }}
          query={overview}
          site={site.data}
          projectScoring={scoring}
        />
        <ProjectProgress data={data} />
        <section id="contribute" className="project-participation">
          <h2>{tr('参与指南', 'Participation guide')}</h2>
          <div className="project-roles">
            {roles.map(([name, description], i) => (
              <section key={name}>
                <div className="project-eyebrow">0{i + 1}</div>
                <h2>{name}</h2>
                <p>{description}</p>
              </section>
            ))}
          </div>

          <p>
            {tr(
              '公告合入后才能认领，成果获批后才进入 Lean 核验，通过后才能合入。正式合入的文件只读，扩展须另取数学模块名，路径不含用户名和流水号。',
              'Merged proposals open for claims. Approved implementations must pass Lean verification before merge. Merged files remain read-only. Name extensions for their mathematics. Omit user names and serial numbers.',
            )}
          </p>
          <p>{scoring}</p>
          <a
            className="project-source"
            href={'https://github.com/' + data.repository + '/tree/main/' + data.root}
          >
            {data.root} <ExternalLink size={14} />
          </a>
        </section>
        <CommunityBand site={site.data} inline />
      </main>
      <DeskFooter site={site.data} />
    </>
  )
}
