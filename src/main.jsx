import './js/effects.mjs'
import { Component } from 'react'
import { preload } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { route } from './js/routes.mjs'
import { lang, tr } from './js/config.mjs'
import { Loading } from './components/Common'
import { moduleSlot } from './components/ModuleSlot'
import { prepareHome } from './features/desks/chunks'
import fieldImage from './features/desks/hua-field-color.webp'
import { useFrontend, useTitle } from './hooks'
import { useDeskQueries } from './features/desks/useDesk'
import { publicReadPolicy } from './api/http.mjs'
import './js/origin.mjs'
import './css/site.css'

const pages = {
  desk: () => (route.topic ? import('./pages/Desk') : import('./pages/Workspace')),
  project: () => import('./pages/ProjectDesk'),
  directory: () => import('./pages/Directory'),
  ratings: () => import('./pages/Ratings'),
  papers: () => import('./pages/Papers'),
  'my-proofs': () => import('./pages/MyProofs'),
  settings: () => import('./pages/Papers'),
  community: () => import('./pages/Community'),
  counterexample: () => import('./pages/Counterexample'),
  changes: () => import('./pages/Changes'),
  versions: () => import('./pages/Versions'),
}
const client = new QueryClient({
  defaultOptions: {
    queries: { ...publicReadPolicy, staleTime: 30000, refetchOnWindowFocus: false },
  },
})
if (route.topic) document.body.dataset.problem = route.topic
const DocumentPage = pages[route.page] && moduleSlot(pages[route.page])
DocumentPage?.preload()
if (route.page === 'desk' && !route.topic && !new URLSearchParams(location.search).has('lemma')) {
  const hash = location.hash
  if (!hash || hash === '#top') preload(fieldImage, { as: 'image', fetchPriority: 'high' })
  if (['', '#top', '#rankings', '#site-rankings', '#donations', '#share-card'].includes(hash))
    prepareHome(hash)
}

function PageLoader(props) {
  return (
    <DocumentPage
      failure={<PageUnavailable />}
      fallback={
        <main className="shell page-state">
          <Loading />
        </main>
      }
    >
      {({ default: Page }) => <Page {...props} />}
    </DocumentPage>
  )
}

// Start this document's public reads while its page module loads. Keep the
// same observers while loading so an early error doesn't retry on mount.
function DeskEntry() {
  const { site, desk } = useDeskQueries()
  return <PageLoader site={site} desk={desk} />
}

function DirectoryEntry() {
  const site = useFrontend('site')
  const problems = useFrontend('problems')
  return <PageLoader site={site} problems={problems} />
}

const Entry =
  route.page === 'desk' || route.page === 'project'
    ? DeskEntry
    : route.page === 'directory'
      ? DirectoryEntry
      : PageLoader

function PageUnavailable() {
  const title = tr('页面暂时无法加载', 'Page unavailable')
  useTitle(title)
  return (
    <main className="shell page-state">
      <h1>{title}</h1>
      <div className="contribute-actions">
        <button className="button button-primary" onClick={() => location.reload()}>
          {tr('重试', 'Retry')}
        </button>
        <a className="button" href={'/?lang=' + lang}>
          {tr('返回首页', 'Home')}
        </a>
      </div>
    </main>
  )
}

class PageBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed || !DocumentPage) return <PageUnavailable />
    return this.props.children
  }
}

createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={client}>
    <PageBoundary>
      <Entry />
    </PageBoundary>
  </QueryClientProvider>,
)
