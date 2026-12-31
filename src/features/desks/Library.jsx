import { memo, useMemo } from 'react'
import { X } from 'lucide-react'
import { LemmaTable } from '../../components/Research'
import { TaskDialog } from '../../components/TaskDialog'
import { ModuleBoundary } from '../../components/ModuleBoundary'
import { lang, locale, tr } from '../../js/config.mjs'
import { localize } from '../../js/overview.mjs'
import { routeOptions } from './prelude.mjs'
import { mainPrograms } from './profile'
import { libraryHash, libraryParams } from './workspace.mjs'
import { navigate } from './location'

function routeTitle(id, track) {
  if (track) return localize(track.title, lang)
  // A few lemmas belong to a field without being assigned to one of its routes.
  if (mainPrograms.has(id)) return tr('未归入具体路线', 'Not assigned to a route')
  if (id === 'default') return tr('默认路线', 'Default route')
  return id
}

function updateFilters(filters, change) {
  navigate(libraryHash({ ...filters, page: 1, ...change }))
  if (change.page) document.getElementById('library')?.scrollIntoView({ behavior: 'instant' })
}

// The detail ID changes independently of the table's filters and query.
const LibraryResults = memo(function LibraryResults({ routes, ...filters }) {
  return (
    <LemmaTable
      standalone
      programs={mainPrograms}
      routes={routes}
      filters={filters}
      update={(change) => updateFilters(filters, change)}
      openGap={(id) => navigate(libraryHash({ ...filters, lemma: id }), true)}
    />
  )
})

export function Library({ hash, overview }) {
  const { lemma, ...filters } = libraryParams(hash)
  const { q, state, page, route, rarity } = filters
  const narrowed = q.trim() || route || rarity !== 'all'
  const { tracks, program_counts, route_counts } = overview ?? {}
  const routes = useMemo(
    () => routeOptions({ tracks, program_counts, route_counts }, routeTitle),
    [tracks, program_counts, route_counts],
  )
  const selected = lemma || new URLSearchParams(location.search).get('lemma')
  function close() {
    if (!selected) return
    if (history.state?.fromLibrary) history.back()
    else navigate(libraryHash(filters))
  }
  return (
    <section className="library-page" id="library" aria-labelledby="library-title">
      <div className="workspace-title">
        <div>
          <h1 id="library-title">{tr('引理库', 'Lemma library')}</h1>
          <p>
            {tr(
              '按题号、关键词或 Lean 命题查找引理，打开一条查看题面与核验证据。',
              'Search by ID, keyword or Lean statement. Open a result for its statement and verification evidence.',
            )}
          </p>
        </div>
        <div className="library-presets">
          {(q || route || rarity !== 'all' || state !== 'all' || page > 1) && (
            <button
              type="button"
              onClick={() => updateFilters(filters, { q: '', state: 'all', route: '', rarity: 'all' })}
            >
              <X size={14} />
              {tr('清除筛选', 'Reset')}
            </button>
          )}
          <button
            type="button"
            aria-pressed={state === 'available'}
            onClick={() => updateFilters(filters, { state: state === 'available' ? 'all' : 'available' })}
          >
            <i className="live-light" aria-hidden />
            {narrowed ? tr('仅看可领取', 'Available only') : tr('可领取', 'Available')}
            {!narrowed && overview?.available != null && ' · ' + overview.available.toLocaleString(locale)}
          </button>
        </div>
      </div>
      <LibraryResults routes={routes} {...filters} />
      <ModuleBoundary version={selected}>
        <TaskDialog id={selected} onClose={close} programs={mainPrograms} />
      </ModuleBoundary>
    </section>
  )
}
