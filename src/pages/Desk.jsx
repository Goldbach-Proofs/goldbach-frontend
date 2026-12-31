import { useEffect, useRef } from 'react'
import { useDeskProfile } from '../features/desks/useDesk'
import { ModuleBoundary } from '../components/ModuleBoundary'
import { lang, tr } from '../js/config.mjs'
import { initClickTracker, initDesktopChrome, initPromptControls, initStageDialogs } from '../js/chrome.mjs'
import { useInitialAnchor, useOverview, useTitle } from '../hooks'
import { Navigation } from '../components/Navigation'
import { Overview, Status } from '../components/Overview'
import { CommunityBand } from '../components/WebContent'
import { Loading, Failure } from '../components/Common'
import { Community, Records } from '../components/Records'
import { DeskBoards, DeskFooter } from '../components/DeskBoards'
import { Research } from '../components/Research'
import { Contribute } from '../content/Participation'
import { TwinPreview } from '../features/desks/TwinPreview'

function Board({ site, profile, query, desk }) {
  const graph = useRef(null)
  const { data, isError } = query
  useEffect(() => {
    initPromptControls()
    initDesktopChrome(() => graph.current?.clearFocus())
    initClickTracker()
    initStageDialogs()
    import('../js/share-card.js').then(({ initShareCard }) => initShareCard())
  }, [])
  useInitialAnchor(Boolean(data || isError))
  return (
    <>
      <Navigation topicDesk={profile} />
      <ModuleBoundary version={data} retry={query.refetch}>
        <Status data={data} site={site} prompt={profile.prompt} />
      </ModuleBoundary>
      <main id="main" className="shell">
        {profile.project && (
          <a className="text-link" href={'/problems/?project=' + profile.slug + '&lang=' + lang}>
            {tr('← 返回工程制研究台', '← Back to project desk')}
          </a>
        )}
        {desk.data && desk.isError && (
          <Failure
            query={desk}
            text={tr(
              '研究台资料更新失败，当前显示上次加载的内容。',
              'Showing the previous desk information because the refresh failed.',
            )}
          />
        )}
        <ModuleBoundary version={data} retry={query.refetch}>
          <Overview query={query} site={site} profile={profile} />
        </ModuleBoundary>
        <DeskBoards profile={profile} query={query} site={site} />
        <Research profile={profile} query={query} map={graph}>
          <ModuleBoundary id="community" version={data?.desk} retry={query.refetch}>
            <Community desk={data?.desk} failed={isError} />
          </ModuleBoundary>
          <ModuleBoundary id="records" version={data?.results}>
            <Records latest={data?.results[0]} />
          </ModuleBoundary>
        </Research>
        <Contribute />
        <CommunityBand site={site} inline />
      </main>
      <DeskFooter site={site} />
    </>
  )
}

export default function Desk({ site, desk }) {
  const profile = useDeskProfile(desk.data)
  const unavailable = desk.isError && (!desk.data || desk.error.status === 404)
  const query = useOverview(Boolean(desk.data) && !unavailable && !profile.preview)
  const issue =
    unavailable &&
    (desk.error.status === 404
      ? tr('未找到公开研究台。', 'Research desk not found.')
      : tr('研究台暂时无法加载。', 'Research desk unavailable.'))
  useTitle(issue || profile.title, issue || profile.question)
  if (desk.isPending)
    return (
      <main className="shell page-state">
        <Loading />
      </main>
    )
  if (unavailable)
    return (
      <>
        <Navigation />
        <main id="main" className="shell page-state" aria-live="polite">
          <h1>{issue}</h1>
          <div className="contribute-actions">
            <a className="button button-primary" href={'/problems/?lang=' + lang}>
              {tr('返回猜想目录', 'Research problems')}
            </a>
            <button
              className="button"
              type="button"
              onClick={() => desk.refetch()}
              disabled={desk.isFetching}
            >
              {tr('重试', 'Retry')}
            </button>
          </div>
        </main>
      </>
    )
  if (profile.preview) return <TwinPreview profile={profile} site={site.data} />
  return <Board site={site.data} profile={profile} query={query} desk={desk} />
}
