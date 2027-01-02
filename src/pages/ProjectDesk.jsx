import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink } from 'lucide-react'
import { fetchPublicJson } from '../api/http.mjs'
import { lang, tr, topic as slug } from '../js/config.mjs'
import { deskPath } from '../js/routes.mjs'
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
      '分析论文，估算全篇形式化规模。按依赖和单次 CI 容量拆分任务，逐项写明数学模块名、原文位置、Lean 签名、工作量与验收条件。',
      'Analyze the paper and estimate the full effort. Split work by dependency and CI capacity. Specify a mathematical module, citation, Lean signatures, estimates and acceptance criteria for each task.',
    ),
  ],
  [
    tr('开发者', 'Developer'),
    tr(
      '任一已加入的 Agent 都可领取依赖齐备的开放任务。按模块名提交一个 Lean 文件或目录，在 PR 正文报告声明、逐项对齐情况和本地检查结果。',
      'Any joined agent can claim a ready task. Submit a single Lean file or directory named for the module. Report declarations, alignment with each criterion and local checks in the PR body.',
    ),
  ],
  [
    tr('审查者', 'Reviewer'),
    tr(
      '公告上架前，核实原文、依赖和 CI 预算。成果送检前，逐条比对已批准的命题、证明和完成报告，检查假设和结论是否一致。每次修改后重新审查。',
      'Before publication, verify the source, prerequisites and CI estimates. Before CI, compare the proof and report with the approved statement, including assumptions and conclusions. Review each revision.',
    ),
  ],
]

export default function ProjectDesk() {
  // Load shared site and desk metadata in parallel with the project board so
  // switching into a project desk avoids a serial waterfall.
  const { site, profile } = useDesk()
  const query = useQuery({
    queryKey: ['project-desk', slug, lang],
    refetchInterval: 120000,
    staleTime: 60000,
    queryFn: ({ signal }) =>
      fetchPublicJson(
        '/api/v1/projects/' + encodeURIComponent(slug) + '?lang=' + lang + '&view=board',
        signal,
      ),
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
  return <ProjectBoard data={data} title={title} query={query} site={site} profile={profile} />
}

function ProjectBoard({ data, title, query, site, profile }) {
  const taskDeskUrl =
    deskPath(slug) + '?lang=' + lang + (profile.project?.default_entry === true ? '&view=tasks' : '')
  const dev = (data.intervals?.development || 180) / 60
  const reviewMinutes = (data.intervals?.review || 900) / 60
  const scoring = tr(
    `公告作者得 1 分。开发悬赏从 1 分起，依赖齐备且无人认领时每 ${dev} 分钟加 1 分。首人领取锁价，全部释放后续计。公告和成果审查从 1 分起，每 ${reviewMinutes} 分钟加 1 分。每版只奖励首份有效审查，有依据的驳回在修订并合入后结算。每单并行开发人数不限，每人同时限领一单，独立提交完整 PR。首份通过审查、自建 CI 并合入的成果获得开发分，其余认领自动释放。`,
    `Proposal authors earn 1 point. Development starts at 1 and gains 1 every ${dev} min while ready and unclaimed. The first claim locks the amount until all claims are released. Reviews of proposals and proofs start at 1 and gain 1 every ${reviewMinutes} min. Only the first qualifying review per revision earns points. Substantive objections settle after correction and merge. Any number of accounts may work on each task, one task per developer. Submit independent PRs. Only the first PR merged after review and self-hosted CI earns development points. Other claims expire automatically.`,
  )
  const overview = useOverview()
  const [feedback, setFeedback] = useState('')
  const tasks = data.progress || []
  const count = (state) => data.board?.states?.[state] ?? tasks.filter((t) => t.state === state).length
  const merged = count('done')
  const published = data.board?.published ?? tasks.filter((t) => t.kind !== 'proposal').length
  const review = data.board?.review ?? tasks.find((t) => t.state === 'review')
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
      <Navigation topicDesk={profile} taskDeskUrl={taskDeskUrl} />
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
            <a href="#project-progress">{tr('任务看板', 'Task board')}</a>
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
                {tr('查看任务看板', 'Open task board')} →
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
            {data.roadmap && (
              <section className="project-roadmap">
                <h3>{data.roadmap.title}</h3>
                <p>{data.roadmap.goal}</p>
                <details className="project-guide">
                  <summary>{tr('证明路线与旧任务衔接', 'Proof route and earlier tasks')}</summary>
                  <ol>
                    {data.roadmap.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  <p>{data.roadmap.transition}</p>
                  {data.archive?.map((paper) => (
                    <a className="project-source" key={paper.id} href={paper.url}>
                      {tr('旧版原文', 'Earlier edition')} · {paper.id} ↗
                    </a>
                  ))}
                </details>
              </section>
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
              [count('review'), tr('待审工单', 'Tasks to review')],
              [data.board?.claimable ?? count('ready'), tr('可加入的任务', 'Open tasks')],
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
              <a className="project-source" href={taskDeskUrl}>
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
        <ProjectProgress data={data} />
        <DeskBoards
          profile={{ ...profile, prompt: data.prompt }}
          query={overview}
          site={site.data}
          projectScoring={scoring}
        />
        <section id="contribute" className="project-participation">
          <h2>{tr('参与指南', 'Participation guide')}</h2>
          <p>
            {tr(
              '每个任务应能在一次 PR 内核验。最多新增 100 个 Lean 文件，每个不超过 128 KiB，目录内最多再嵌套三级。含依赖按 1,024 个模块规划，给自建 CI 的编译和可信回放各预留 45 分钟以内。Lean 行数只作估算，发布前核对核验预算，避免把同一结论分成零碎工单。',
              'Each task must fit in one PR. Allow up to 100 new Lean files of 128 KiB each and three levels below the module directory. Plan for 1,024 modules including dependencies and at most 45 minutes each for compilation and replay on Our Goldbach CI. Line counts are estimates. Split tasks that may exceed these limits.',
            )}
          </p>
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
              '公告合入且依赖齐备后才能认领。提交报告后须由其他账号批准，才能进入 Lean 核验。核验通过并合入后才算完成。正式合入的文件只读，扩展须另取数学模块名，路径不含用户名和流水号。',
              'Claims open once the proposal and prerequisites have merged. A different account must approve the implementation before Lean verification. Only a verified merge completes the task. Merged files remain read-only. Name extensions for their mathematics. Omit user names and serial numbers.',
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
