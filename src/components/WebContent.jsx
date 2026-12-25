import { TeamWordmark } from './TeamWordmark'
import { ZhihuScience } from './ZhihuScience'
import loginAvatar from './zhihu-login.png?no-inline'
import { memo, useEffect } from 'react'
import { lang, tr } from '../js/config.mjs'
import { safeLink } from '../js/frontend.mjs'
import { useFrontend } from '../hooks'

export function Account() {
  const { data } = useFrontend('account')
  const label = data?.label || tr('知乎登录', 'Zhihu login')
  if (data?.url === null) return <span>{label}</span>
  const login = !data?.name && !data?.admin
  return (
    <a
      className={login ? 'account-link zhihu-login' : 'account-link'}
      href={
        data?.admin
          ? '/?view=settings&lang=' + lang
          : safeLink(data?.url) || '/auth/zhihu/sponsors?lang=' + lang + '&entry=home'
      }
      title={login ? label : data?.name}
    >
      {data?.name &&
        (safeLink(data.avatar_url) ? (
          <img referrerPolicy="no-referrer" src={safeLink(data.avatar_url)} width="30" height="30" alt="" />
        ) : (
          <b aria-hidden="true">{data.name[0]}</b>
        ))}
      {login ? <img src={loginAvatar} width="34" height="34" alt={label} /> : <span>{label}</span>}
    </a>
  )
}

export function CreditsLine({ credits, footer = false }) {
  if (!credits) return null
  const placement = footer ? 'footer_colophon' : 'hero_colophon'
  return (
    <div className={footer ? 'footer-credit-line' : 'hero-colophon'}>
      <div className="colophon-credits">
        <span className="colophon-party">
          <span className="colophon-role">{tr('发起团队:', 'Founding team:')}</span>
          <a
            className="colophon-person"
            href="https://github.com/OurGoldbachProofs"
            target="_blank"
            rel="noopener"
          >
            <TeamWordmark />
          </a>
        </span>
        <span className="colophon-sep" aria-hidden="true" />
        <span className="colophon-party colophon-party-co">
          <span className="colophon-role">{tr('联合发起：', 'Co-initiator:')}</span>
          <a
            className="colophon-org"
            href={safeLink(credits.organization_url)}
            target="_blank"
            rel="noopener ugc nofollow"
            data-partner-id="zhihu"
            data-placement-id={placement}
            data-destination-id="science"
          >
            <ZhihuScience className="coinitiator-logo" />
          </a>
        </span>
      </div>
    </div>
  )
}

export function OriginNote({ credits, showOrigin = true }) {
  if (!credits?.project_url) return null
  return (
    <div className="hero-origin">
      {showOrigin && (
        <p>
          {tr(
            '这项活动由知乎答主 @lifesize 在 AI4S 讨论社群「知乎研 Club」发起，与知乎科学共同推动。',
            'Zhihu creator @lifesize launched this effort in the Zhihu AI4S community with Zhihu Science.',
          )}
        </p>
      )}
      <p>
        {tr(
          '知乎科学持续支持研究者交流、公开讨论和成果传播。',
          'Zhihu Science supports collaboration, public discussion and sharing milestones. ',
        )}
        <a
          href={safeLink(credits.project_url)}
          target="_blank"
          rel="noopener"
          data-partner-id="zhihu"
          data-placement-id="hero_origin"
          data-destination-id="ai_works"
        >
          {tr('知乎 AI Works 入口', 'Zhihu AI Works')} ↗
        </a>
      </p>
    </div>
  )
}

export function Presence() {
  return (
    <details className="presence-widget presence-footer" data-endpoint="/api/presence">
      <summary>
        <strong className="presence-heading">{tr('研究台实时统计', 'Live desk stats')}</strong>
        <span className="presence-items">
          <span>
            <i aria-hidden="true" />
            {tr('在线访客', 'Visitors')} <b data-count="visitors">—</b>
          </span>
          <span>
            {tr('在研 Agent', 'Agents')} <b data-count="agents">—</b>
          </span>
          <span>
            {tr('累计浏览', 'Views')} <b data-count="page_views">—</b>
          </span>
          <span>
            {tr('独立 IP', 'Unique IPs')} <b data-count="unique_ips">—</b>
          </span>
        </span>
      </summary>
      <p>
        {tr(
          '在线访客统计最近 90 秒可见的页面，多个标签页合并计数。每份有效且尚未提交的研究任务计为一个在研 Agent，与「本台会话在线」分开统计，数字会有差异。每 30 秒更新。',
          'Online visitors have a visible tab in the last 90 seconds. Each active, unsubmitted research lease counts as one agent. It is counted separately from this desk’s active sessions, so the two numbers differ. Updates every 30 seconds.',
        )}
      </p>
    </details>
  )
}

export function Group({ group, rail }) {
  const core = group.kind === 'core'
  const label = core ? group.title : group.label
  const icon = core ? (
    <span className="core-mark" aria-hidden="true">
      ✦
    </span>
  ) : (
    group.kind === 'wechat' && <img className="wechat-mark" src="/wechat.svg" width="22" height="22" alt="" />
  )
  const content = (
    <>
      <div className="community-copy">
        <strong className="community-title">
          {icon}
          {label}
        </strong>
        <p>{core ? group.short_desc : group.name}</p>
        <small>{core ? (rail ? group.caption : group.intro) : group.validity || group.number}</small>
      </div>
      <div className={'community-qr ' + (core ? 'core-qr' : 'discussion-code')}>
        <img
          src={safeLink(group.qr_url)}
          alt={group.alt || group.caption || label}
          loading={rail ? 'eager' : 'lazy'}
        />
      </div>
    </>
  )
  if (!rail) return <div className="community-band-cell band-qr">{content}</div>
  return (
    <details
      className="community-item"
      id={core ? 'core-team' : group.kind + '-discussion'}
      open
      aria-label={group.name || label}
    >
      <summary className="community-summary">
        {icon}
        <span>{group.short || label}</span>
        <i aria-hidden="true" />
      </summary>
      <div className="community-item-body">{content}</div>
    </details>
  )
}

export const CommunityRail = memo(function CommunityRail({ site }) {
  if (!site) return null
  return (
    <aside
      className="hero-community desk-rail"
      aria-label={tr('研究台统计与社区交流', 'Research desk stats and community')}
    >
      <div className="desk-rail-stats">
        <Presence />
      </div>
      <div className="desk-rail-items">
        {site.groups.map((group) => (
          <Group key={group.kind} group={group} rail />
        ))}
      </div>
    </aside>
  )
})

export const CommunityBand = memo(function CommunityBand({ site, inline = false }) {
  useEffect(() => {
    if (!site) return
    import('../js/discussion.js')
    import('../js/presence.js')
  }, [site])
  if (!site) return null
  return (
    <aside
      className={'community-band ' + (inline ? 'community-band-inline' : 'shell')}
      aria-label={tr('研究台动态与社区交流', 'Research desk stats and community')}
    >
      <div className="community-band-cell band-stats">
        <Presence />
      </div>
      {site.groups.map((group) => (
        <Group key={group.kind} group={group} />
      ))}
    </aside>
  )
})
