import { useState, useRef, useEffect } from 'react'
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
  const ref = useRef(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!window.IntersectionObserver) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '320px' },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return (
    <section ref={ref} className="shell research-links">
      <h2>
        <a href={libraryPath}>{tr('科研成果', 'Research papers')} ↗</a>
      </h2>
      {visible && <Highlights />}
    </section>
  )
}
function Highlights() {
  const { data } = useFrontend('papers')
  return (
    <div>
      {data?.papers
        ?.filter((p) => ['SSR', 'UR', 'EX'].includes(p.grade))
        .slice(0, 2)
        .map((p) => (
          <article key={p.id}>
            <small>{p.grade}</small>
            <h3>
              <a href={paperPath(p.id)}>{p.title}</a>
            </h3>
          </article>
        ))}
    </div>
  )
}
