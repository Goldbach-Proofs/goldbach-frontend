import { memo, useLayoutEffect, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { lang, tr } from '../js/config.mjs'
import { frontendData, safeLink } from '../js/frontend.mjs'
import { staggerIn } from '../js/motion.mjs'
import { useDebounced } from '../hooks'
import { Failure, Loading } from './Common'

function Donation({ item, labels }) {
  return (
    <li className={'entry' + (item.time ? '' : ' no-time')}>
      {item.time && <time>{item.time}</time>}
      <span className={'avatar' + (item.anonymous ? ' anon' : '')} aria-hidden="true">
        {item.initial}
      </span>
      <div className="who">
        <strong>{item.name}</strong>
        {item.message && <span className="msg">{item.message}</span>}
        {item.subtitle && <span className="sub">{item.subtitle}</span>}
      </div>
      <div className={'amount' + (item.amount === null ? ' hidden' : '')}>
        <strong>{item.amount ?? labels.hidden_amount}</strong>
      </div>
    </li>
  )
}

const DonationPage = memo(function DonationPage({ items, labels }) {
  return items.map((item, i) => <Donation key={i} item={item} labels={labels} />)
})

function Support({ labels, children, className }) {
  return (
    <a
      href={safeLink(labels.url)}
      target="_blank"
      rel="noopener"
      className={className}
      data-partner-id="afdian"
      data-placement-id="donations_board"
      data-destination-id="donate"
    >
      {children}
    </a>
  )
}

function Panel({ tab, labels, active, turn }) {
  const [input, setInput] = useState('')
  const q = useDebounced(input.trim())
  const query = useInfiniteQuery({
    queryKey: ['donations', lang, tab, q],
    enabled: active,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      frontendData('donations', { tab, page: pageParam, ...(q ? { q } : {}) }, signal),
    getNextPageParam: (last) => (last.more_label ? last.page + 1 : undefined),
  })
  const pages = query.data?.pages
  const last = pages?.at(-1)
  const panel = useRef(null)
  const ready = active && Boolean(pages)
  useLayoutEffect(() => {
    if (ready) staggerIn(panel.current.querySelectorAll('.entry'), turn)
  }, [ready])
  return (
    <div className="donations-panel" data-donations-panel={tab} hidden={!active} ref={panel}>
      {tab === 'all' && (
        <div className="donations-search">
          <input
            type="search"
            id="donations-q"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={40}
            aria-label={labels.search_label || tr('搜索昵称', 'Search nickname')}
            placeholder={labels.search_placeholder || tr('搜索昵称', 'Search nickname')}
          />
        </div>
      )}
      <div className="donations-scroll" data-donations-scroll="" key={q}>
        {query.isPending && active && <Loading />}
        {pages && !last.empty && (
          <ul className="donations-feed" data-donations-list="">
            {pages.map((page) => (
              <DonationPage key={page.page} items={page.items} labels={labels} />
            ))}
          </ul>
        )}
        {last?.empty && (
          <div className="donations-empty">
            <strong>{last.empty_title}</strong>
            <p>
              {last.empty_text} <Support labels={labels}>{labels.cta}</Support>
            </p>
          </div>
        )}
        {query.isError && <Failure query={query} />}
      </div>
      <div className="donations-panel-foot">
        <span className="donations-total" data-donations-count="">
          {last?.count_label}
        </span>
        {query.hasNextPage && (
          <button
            type="button"
            className="donations-more"
            data-donations-more=""
            disabled={query.isFetching}
            onClick={() => query.fetchNextPage()}
          >
            {last.more_label}
          </button>
        )}
      </div>
    </div>
  )
}

export function Donations({ labels, embedded = false }) {
  const Container = embedded ? 'div' : 'section'
  const [{ tab, turn }, setTab] = useState({ tab: labels.tabs.all ? 'all' : 'today', turn: 0 })
  const tabs = Object.keys(labels.tabs)
  return (
    <Container
      className="donations"
      id={embedded ? undefined : 'donations'}
      aria-labelledby={embedded ? undefined : 'donations-title'}
    >
      <div className="donations-head">
        <div>
          {!embedded && <h2 id="donations-title">{tr('爱发电捐款榜', 'Afdian donations')}</h2>}
          <p className="donations-sub">
            {labels.sub}
            <span className="sep">/</span>
            <Support labels={labels}>{labels.source}</Support>
          </p>
        </div>
        <Support className="donations-cta" labels={labels}>
          <span>{labels.cta}</span>
          <span className="arrow" aria-hidden="true">
            ↗
          </span>
        </Support>
      </div>
      <div className="donations-usage">
        <h3>{labels.usage_title}</h3>
        <p>{labels.usage}</p>
      </div>
      <div className="donations-toolbar">
        <div
          className="donations-tabs"
          role="group"
          aria-label={labels.tabs_label || tr('捐赠记录', 'Donation history')}
        >
          {Object.entries(labels.tabs).map(([key, label]) => (
            <button
              type="button"
              key={key}
              data-donations-tab={key}
              aria-pressed={key === tab}
              onClick={() => setTab({ tab: key, turn: Math.sign(tabs.indexOf(key) - tabs.indexOf(tab)) })}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="donations-sync">{labels.sync}</p>
      </div>
      {tabs.map((key) => (
        <Panel key={key} labels={labels} tab={key} active={tab === key} turn={turn} />
      ))}
      <p className="donations-note">{labels.note}</p>
    </Container>
  )
}
