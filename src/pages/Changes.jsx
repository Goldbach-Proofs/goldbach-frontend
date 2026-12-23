import { eventTime, lang, tr } from '../js/config.mjs'
import { useFrontend, useTitle } from '../hooks'
import { Navigation } from '../components/Navigation'
import { safeLink } from '../js/frontend.mjs'
import { Failure, Loading } from '../components/Common'

export default function Changes() {
  const title = tr('路线变更', 'Route changes')
  useTitle(title, title)
  const end = new URLSearchParams(location.search).get('end')
  const history = useFrontend('research-changes', end === null ? {} : { end })
  const data = history.data
  const href = (end) => '?' + new URLSearchParams({ lang, end })
  return (
    <>
      <Navigation />
      <main className="shell changes" id="main">
        <div className="workspace-title">
          <div>
            <h1>{title}</h1>
            <p>
              {tr(
                '研究路线的自动发布记录，从新到旧。',
                'Automated releases of the research roadmap, newest first.',
              )}
            </p>
          </div>
        </div>
        {history.isLoading ? (
          <Loading fill="rows" />
        ) : history.isError ? (
          <Failure query={history} />
        ) : (
          <>
            {data.items.length ? (
              <ol>
                {data.items.map((item, i) => (
                  <li key={i}>
                    <time dateTime={item.at}>{eventTime.format(new Date(item.at))}</time> ·{' '}
                    <a href={safeLink(item.url)}>{item.title}</a>
                    {item.run_url && (
                      <>
                        {' '}
                        · {item.actor} · <a href={safeLink(item.run_url)}>CI</a>
                      </>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p>{tr('尚无自动发布记录。', 'No automated releases yet.')}</p>
            )}
            <nav>
              {data.previous_end != null && <a href={href(data.previous_end)}>{tr('上一页', 'Previous')}</a>}
              {data.next_end != null && <a href={href(data.next_end)}>{tr('下一页', 'Next')}</a>}
            </nav>
          </>
        )}
      </main>
    </>
  )
}
