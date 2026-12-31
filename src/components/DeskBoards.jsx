import { strings, tr } from '../js/config.mjs'
import { Credits, ShareDialog } from '../content/Notices'
import { CreditsLine } from './WebContent'
import { ModuleBoundary } from './ModuleBoundary'
import { Rankings, SiteRankings } from './Rankings'
import { Donations } from './Donations'

export function DeskBoards({ profile, query, site, projectScoring }) {
  const { data, isError } = query
  return (
    <>
      {profile.features.rankings && (
        <ModuleBoundary
          id="rankings"
          version={data?.desk?.rankings}
          retry={query.refetch}
          label={strings.rankingsUnavailable}
        >
          <Rankings
            projectScoring={projectScoring}
            prompt={profile.prompt}
            data={data?.desk}
            failed={isError}
            query={query}
          />
        </ModuleBoundary>
      )}
      {profile.features.rankings && (
        <ModuleBoundary id="site-rankings" version={data} label={strings.rankingsUnavailable}>
          <SiteRankings />
        </ModuleBoundary>
      )}
      {site?.donations && (
        <ModuleBoundary id="donations" version={site.donations}>
          <Donations labels={site.donations} />
        </ModuleBoundary>
      )}
    </>
  )
}

export function DeskFooter({ site }) {
  return (
    <>
      <Credits
        credit={<CreditsLine credits={site?.credits} footer />}
        filing={
          site?.filing && (
            <div className="footer-filing">
              <a href="https://beian.miit.gov.cn/">{site.filing}</a>
            </div>
          )
        }
      />
      <footer className="shell">
        <a href="/versions">Git versions / 版本对比</a>
      </footer>
      <a
        className="to-top"
        href="#top"
        aria-label={tr('回到顶部', 'Back to top')}
        title={tr('回到顶部', 'Back to top')}
      >
        <span aria-hidden="true">↑</span>
      </a>
      <ShareDialog />
    </>
  )
}
