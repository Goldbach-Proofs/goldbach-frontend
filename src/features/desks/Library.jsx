import { X } from 'lucide-react'
import { LemmaTable } from '../../components/Research'
import { TaskDialog } from '../../components/TaskDialog'
import { ModuleBoundary } from '../../components/ModuleBoundary'
import { locale, tr } from '../../js/config.mjs'
import { mainPrograms } from './profile'
import { libraryHash, libraryParams } from './workspace.mjs'
import { navigate } from './location'

export function Library({ hash, overview }) {
  const { q, state, page, lemma } = libraryParams(hash)
  const filters = { q, state, page }
  const selected = lemma || new URLSearchParams(location.search).get('lemma')
  function open(id) {
    navigate(libraryHash({ ...filters, lemma: id }), true)
  }
  function close() {
    if (!selected) return
    if (history.state?.fromLibrary) history.back()
    else navigate(libraryHash(filters))
  }
  function update(change) {
    navigate(libraryHash({ ...filters, page: 1, ...change }))
    if (change.page) document.getElementById('library')?.scrollIntoView({ behavior: 'instant' })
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
          {(q || state !== 'all' || page > 1) && (
            <button type="button" onClick={() => update({ q: '', state: 'all' })}>
              <X size={14} />
              {tr('清除筛选', 'Reset')}
            </button>
          )}
          <button
            type="button"
            aria-pressed={state === 'available'}
            onClick={() => update({ state: state === 'available' ? 'all' : 'available' })}
          >
            <i className="live-light" aria-hidden />
            {q.trim() ? tr('仅看可领取', 'Available only') : tr('可领取', 'Available')}
            {!q.trim() && overview?.available != null && ' · ' + overview.available.toLocaleString(locale)}
          </button>
        </div>
      </div>
      <LemmaTable standalone programs={mainPrograms} filters={filters} update={update} openGap={open} />
      <ModuleBoundary version={selected}>
        <TaskDialog id={selected} onClose={close} programs={mainPrograms} />
      </ModuleBoundary>
    </section>
  )
}
