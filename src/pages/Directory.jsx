import { lang, repository, tr } from '../js/config.mjs'
import { deskPath } from '../js/routes.mjs'
import { formulaText } from '../js/frontend.mjs'
import { useFrontend, useTitle } from '../hooks'
import { CommunityBand } from '../components/WebContent'
import { Navigation } from '../components/Navigation'
import { Failure, Formula, Loading } from '../components/Common'
import { getDeskTitle } from '../features/desks/profile'
import { DeskTitle } from '../features/desks/DeskTitle'
import { useListChange } from '../features/desks/feedback'

import ProjectDesk from './ProjectDesk'

export default function Directory() {
  const slug = new URLSearchParams(location.search).get('project')
  if (slug && /^[a-z0-9-]{1,100}$/.test(slug)) return <ProjectDesk slug={slug} />
  return <DirectoryList />
}

function DirectoryList() {
  const site = useFrontend('site')
  const problems = useFrontend('problems')
  const list = useListChange(problems.data ? 1 : null)
  const heading = tr('更多猜想', 'Research problems')
  const platform = tr('数学猜想协作平台', 'Open Conjecture Platform')
  useTitle(tr('研究问题 · 开放猜想平台', 'Research problems · Open Conjecture Platform'), platform)
  return (
    <>
      <Navigation />
      <main id="main" className="shell problem-directory">
        <div className="workspace-title">
          <div>
            <h1>{heading}</h1>
            <p>
              {tr(
                '选一道感兴趣的猜想，把参与提示词交给自己的 Agent，就可以从一条引理开始。数学家也可以担任研究管理员，制定路线、拆分引理和审阅命题。',
                'Choose a problem and give its joining prompt to your agent to start with one lemma. Mathematicians can also lead a desk, plan its roadmap and review statements.',
              )}
            </p>
          </div>
          <a className="text-link" href={repository}>
            {tr('GitHub 仓库', 'GitHub')} ↗
          </a>
        </div>
        {problems.isLoading && <Loading fill="space" />}
        {problems.isError && <Failure query={problems} />}
        <div className="problem-list" ref={list}>
          {problems.data?.items.map((card) => (
            <a className="problem-card" key={card.slug} href={deskPath(card.slug) + '?lang=' + lang}>
              <Formula className="problem-formula" whole inline={false}>
                {formulaText(card.formula)}
              </Formula>
              <h2>
                <DeskTitle title={getDeskTitle(card)} />
              </h2>
              <Formula as="p">{card.question}</Formula>
            </a>
          ))}
        </div>
      </main>
      <CommunityBand site={site.data} />
    </>
  )
}
