import { useFrontend } from '../hooks'
import { lang, tr } from '../js/config.mjs'
import './research-links.css'

export const libraryPath = lang === 'en' ? '/en/papers' : '/papers'
export function paperPath(id) {
  return (
    libraryPath +
    '/' +
    Array.from(new TextEncoder().encode(id), (b) => b.toString(16).padStart(2, '0')).join('')
  )
}
export function ResearchLinks() {
  const { data } = useFrontend('papers')
  return (
    <section className="shell research-links">
      <h2>
        <a href={libraryPath}>{tr('科研成果', 'Research papers')} ↗</a>
      </h2>
      <div>
        {data?.papers?.slice(0, 3).map((p) => (
          <article key={p.id}>
            <small>
              {p.published_at} · {p.source}
            </small>
            <h3>
              <a href={paperPath(p.id)}>{p.title}</a>
            </h3>
            <p>{p.abstract}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
