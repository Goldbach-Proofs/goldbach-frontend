import { memo, useLayoutEffect, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { lang, tr } from '../js/config.mjs'
import { frontendData, safeLink } from '../js/frontend.mjs'
import { staggerIn } from '../js/motion.mjs'
import { useDebounced } from '../hooks'
import { Failure, Loading } from './Common'

function DonationRank({ rank }) {
  return (
    <span className="donation-rank" aria-label={tr(`第 ${rank} 名`, `Rank ${rank}`)}>
      {rank <= 3 && (
        <svg viewBox="0 0 48 46" aria-hidden="true">
          <path fill="var(--rim)" d="M3 9 15 16 24 3 33 16 45 9 39 33 24 44 9 33Z" />
          <path fill="var(--metal)" d="M6 13 16 19 24 7 32 19 42 13 37 32 24 41 11 32Z" />
          <path fill="#fff" opacity=".48" d="m6 13 10 6 8-12 8 12 10-6-2 8-30 7Z" />
          <path fill="none" stroke="var(--rim)" strokeWidth="1.5" d="m12 32 12 7 12-7" />
          <g fill="var(--metal)" stroke="var(--rim)">
            <circle cx="3.5" cy="9" r="2.5" />
            <circle cx="24" cy="3" r="2.5" />
            <circle cx="44.5" cy="9" r="2.5" />
          </g>
        </svg>
      )}
      <span>{rank}</span>
    </span>
  )
}

function Donation({ item, labels }) {
  const rank = item.amount != null && Number.isSafeInteger(item.rank) && item.rank > 0 ? item.rank : null
  return (
    <li
      className={'entry' + (item.time ? '' : ' no-time')}
      data-rank={rank}
      data-award={rank && rank <= 10 ? (rank <= 3 ? 'crown' : 'badge') : undefined}
    >
      {rank && <DonationRank rank={rank} />}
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
              {last.empty_text} <Support labels={labels}>{tr('前往捐赠', 'Donate')}</Support>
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
  const initialTab = labels.tabs.cumulative ? 'cumulative' : labels.tabs.all ? 'all' : 'today'
  const [{ tab, turn }, setTab] = useState({ tab: initialTab, turn: 0 })
  const tabs = Object.keys(labels.tabs)
  return (
    <Container
      className="donations"
      id={embedded ? undefined : 'donations'}
      aria-labelledby={embedded ? undefined : 'donations-title'}
    >
      <div className="donations-head">
        <div>
          {!embedded && <h2 id="donations-title">{tr('爱发电捐赠榜', 'Afdian donations')}</h2>}
          <p className="donations-sub">
            {labels.sub}
            <span className="sep">/</span>
            <Support labels={labels}>{labels.source}</Support>
          </p>
        </div>
        <Support className="donations-cta" labels={labels}>
          <span>{tr('前往捐赠', 'Donate')}</span>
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
