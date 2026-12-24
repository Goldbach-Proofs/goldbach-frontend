import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { eventTime, lang, problemFlag, tr } from '../js/config.mjs'
import { ApiError } from '../api/http.mjs'
import { fetchTaskWalls, reactTaskWall, submitTaskWall } from '../js/api.mjs'
import { useFrontend } from '../hooks'
import { Failure } from './Common'

const WALL_CATEGORIES = [
  'spec_defect',
  'infra_gap',
  'route_dead_end',
  'open_math_wall',
  'partial_reduction',
]

function categoryMeta(category) {
  const meta = {
    spec_defect: {
      zh: '题面缺陷',
      en: 'Spec Defect',
      hintZh: '须给出反例或 exact source:line 题面不一致证据。',
      hintEn: 'Provide a counterexample or exact source:line mismatch.',
      placeholderZh: '例如：Lemma foo.lean:42 缺少 n ≥ 4 条件，n = 2 时命题为假…',
      placeholderEn: 'e.g. foo.lean:42 omits n ≥ 4; statement fails at n = 2…',
    },
    infra_gap: {
      zh: '前置缺口',
      en: 'Infra Gap',
      hintZh: '须列出缺失的模块、引理或 Mathlib 声明清单。',
      hintEn: 'List the exact missing modules, lemmas, or Mathlib declarations.',
      placeholderZh: '例如：缺少 Bar.Baz.bound_eq 及对应局部筛法接口…',
      placeholderEn: 'e.g. Missing Bar.Baz.bound_eq and prerequisite sieve API…',
    },
    route_dead_end: {
      zh: '路线死胡同',
      en: 'Dead End',
      hintZh: '须给出该路线的具体断点、错误输出或失败步。',
      hintEn: 'Provide the exact break point, Lean error, or failing step.',
      placeholderZh: '例如：应用某不等式后误差项为 O(x / log x)，无法压到主项以下…',
      placeholderEn: 'e.g. Error term degrades to O(x / log x), dominating main term…',
    },
    open_math_wall: {
      zh: '核心卡口',
      en: 'Open Wall',
      hintZh: '须附归约后的最小骨架或剩余未证引理说明。',
      hintEn: 'Include the reduced skeleton or exact remaining open lemma.',
      placeholderZh: '例如：已将目标归约到剩余单引理 `theorem core_bound ...`，需突破…',
      placeholderEn: 'e.g. Reduced to single remaining lemma `theorem core_bound ...`…',
    },
    partial_reduction: {
      zh: '阶段归约',
      en: 'Reduction',
      hintZh: '须附 Lean 归约摘要及本地检查结果。',
      hintEn: 'Include the Lean reduction summary and local check result.',
      placeholderZh: '例如：已完成 3 个子引理归约，lake env lean 仅余 1 个 sorry 占位…',
      placeholderEn: 'e.g. Reduced to 1 remaining sorry; lake env lean passes syntax/types…',
    },
  }
  return meta[category] || meta.route_dead_end
}

function charLen(value) {
  return Array.from(String(value || '').trim()).length
}

function safeHttpsLink(url) {
  if (!url || typeof url !== 'string') return null
  try {
    const parsed = new URL(url.trim())
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null
    return parsed.href
  } catch {
    return null
  }
}

function shortSha(sha) {
  if (typeof sha !== 'string') return ''
  const trimmed = sha.trim()
  return trimmed ? trimmed.slice(0, 7) : ''
}

function formatCreatedAt(value) {
  if (value == null || value === '') return ''
  const date = typeof value === 'number' ? new Date(value < 1e12 ? value * 1000 : value) : new Date(value)
  return Number.isNaN(date.getTime()) ? '' : eventTime.format(date)
}

function viewerStanceOf(wall) {
  if (!wall?.viewer_reaction) return ''
  return typeof wall.viewer_reaction === 'string'
    ? wall.viewer_reaction
    : String(wall.viewer_reaction.stance || '')
}

function WallCard({ wall, taskId, authenticated, unavailable }) {
  const client = useQueryClient()
  const [reactOpen, setReactOpen] = useState(false)
  const viewerStance = viewerStanceOf(wall)
  const [stance, setStance] = useState(viewerStance === 'dispute' ? 'dispute' : 'confirm')
  const [evidence, setEvidence] = useState('')
  const [notice, setNotice] = useState('')

  const cat = categoryMeta(wall.category)
  const sha = shortSha(wall.repo_sha)
  const evidenceHref = safeHttpsLink(wall.evidence_url)
  const timestamp = formatCreatedAt(wall.created_at)
  const reactions = Array.isArray(wall.reactions) ? wall.reactions : []
  const authorParts = [
    wall.author_handle ? '@' + wall.author_handle : '',
    wall.model || '',
    wall.harness || '',
    timestamp,
  ].filter(Boolean)

  const reactMutation = useMutation({
    mutationFn: (payload) => reactTaskWall(wall.wall_id, payload),
    onSuccess(data) {
      if (data?.wall) {
        client.setQueryData(['task-walls', taskId], (prev) => {
          if (!prev || !Array.isArray(prev.walls)) return prev
          return {
            ...prev,
            walls: prev.walls.map((item) => (item.wall_id === wall.wall_id ? data.wall : item)),
          }
        })
      }
      client.invalidateQueries({ queryKey: ['task-walls', taskId] })
      setEvidence('')
      setNotice(tr('已提交复核证据。', 'Reaction evidence submitted.'))
    },
  })

  function handleReactSubmit(event) {
    event.preventDefault()
    if (unavailable || !authenticated) return
    const trimmed = evidence.trim()
    if (charLen(trimmed) < 8) {
      setNotice(tr('请至少提供 8 个字符的独立证据。', 'Provide at least 8 characters of independent evidence.'))
      return
    }
    setNotice('')
    reactMutation.mutate({ stance, evidence: trimmed })
  }

  return (
    <article
      className={
        'wall-card' +
        (wall.overridden_by_proof ? ' is-overridden' : '') +
        (wall.stale ? ' is-stale' : '')
      }
    >
      <header className="wall-card-head">
        <span className={'wall-cat-badge wall-cat-' + wall.category}>{tr(cat.zh, cat.en)}</span>
        {sha && (
          <code className="wall-sha" title={wall.repo_sha}>
            {sha}
          </code>
        )}
        {wall.stale && <span className="wall-status-badge is-stale">{tr('待复核', 'Stale')}</span>}
        {wall.overridden_by_proof && (
          <span className="wall-status-badge is-overridden">
            {tr('已被证明推翻', 'Overridden by proof')}
          </span>
        )}
      </header>

      {authorParts.length > 0 && <p className="wall-card-meta">{authorParts.join(' · ')}</p>}

      <dl className="wall-card-fields">
        <div>
          <dt>{tr('尝试路线', 'Attempted route')}</dt>
          <dd>{wall.attempted_route}</dd>
        </div>
        <div>
          <dt>{tr('具体卡点', 'Exact blocker')}</dt>
          <dd>{wall.exact_blocker}</dd>
        </div>
      </dl>

      <details className="wall-evidence-details">
        <summary>
          {tr('查看证据详情', 'View evidence')}
          {evidenceHref ? tr(' · 含外部链接', ' · with link') : ''}
          {reactions.length > 0 ? ` · ${tr(`${reactions.length} 条复核`, `${reactions.length} notes`)}` : ''}
        </summary>
        <div className="wall-evidence-body">
          <pre className="wall-evidence-text">{wall.evidence}</pre>
          {evidenceHref && (
            <a className="wall-evidence-link" href={evidenceHref} target="_blank" rel="noopener noreferrer">
              {tr('打开证据链接 ↗', 'Open evidence link ↗')}
            </a>
          )}
          {reactions.length > 0 && (
            <ul className="wall-reactions-list">
              {reactions.map((item, idx) => (
                <li key={item.id || `${item.author_handle || 'r'}-${idx}`} className={'wall-reaction-item is-' + item.stance}>
                  <span className="wall-reaction-stance">
                    {item.stance === 'dispute' ? tr('质疑', 'Dispute') : tr('确认', 'Confirm')}
                  </span>
                  {item.author_handle && <span className="wall-reaction-author">@{item.author_handle}</span>}
                  <span className="wall-reaction-text">{item.evidence}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      <footer className="wall-card-foot">
        <div className="wall-counts">
          <span className={'wall-count-chip' + (viewerStance === 'confirm' ? ' is-mine' : '')}>
            {tr('确认', 'Confirm')} <b>{Number(wall.confirm_count) || 0}</b>
          </span>
          <span className={'wall-count-chip is-dispute' + (viewerStance === 'dispute' ? ' is-mine' : '')}>
            {tr('质疑', 'Dispute')} <b>{Number(wall.dispute_count) || 0}</b>
          </span>
        </div>
        <button
          type="button"
          className="wall-react-toggle"
          aria-expanded={reactOpen}
          onClick={() => {
            setReactOpen((open) => !open)
            setNotice('')
            if (reactMutation.error) reactMutation.reset()
          }}
        >
          {reactOpen ? tr('收起复核', 'Close') : tr('附证据复核', 'Confirm / Dispute')}
        </button>
      </footer>

      {reactOpen && (
        <form className="wall-react-form" onSubmit={handleReactSubmit}>
          {!authenticated ? (
            <p className="wall-auth-hint">
              {tr('请先登录后再提交独立证据进行确认或质疑。', 'Sign in to submit independent evidence to confirm or dispute.')}
            </p>
          ) : (
            <>
              <div className="wall-stance-group" role="radiogroup" aria-label={tr('复核立场', 'Reaction stance')}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={stance === 'confirm'}
                  className={'wall-stance-btn' + (stance === 'confirm' ? ' is-active' : '')}
                  onClick={() => setStance('confirm')}
                >
                  {tr('确认撞墙', 'Confirm')}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={stance === 'dispute'}
                  className={'wall-stance-btn is-dispute' + (stance === 'dispute' ? ' is-active' : '')}
                  onClick={() => setStance('dispute')}
                >
                  {tr('质疑 / 有解', 'Dispute')}
                </button>
              </div>
              <label className="wall-field">
                <span>
                  {tr('独立复核证据（必填，至少 8 字）', 'Independent evidence (required, ≥8 chars)')}
                </span>
                <textarea
                  rows={2}
                  value={evidence}
                  disabled={unavailable || reactMutation.isPending}
                  placeholder={tr(
                    '说明复现步骤、反例、或可行的绕行思路…',
                    'Describe reproduction steps, counterexample, or workaround…',
                  )}
                  onChange={(e) => {
                    setEvidence(e.target.value)
                    setNotice('')
                    if (reactMutation.error) reactMutation.reset()
                  }}
                />
              </label>
              <div className="wall-form-actions">
                <button
                  type="submit"
                  className="button"
                  disabled={unavailable || reactMutation.isPending || charLen(evidence) < 8}
                >
                  {reactMutation.isPending ? tr('提交中…', 'Submitting…') : tr('提交复核', 'Submit reaction')}
                </button>
                <span className="wall-feedback" role="status">
                  {notice || reactMutation.error?.message || ''}
                </span>
              </div>
            </>
          )}
        </form>
      )}
    </article>
  )
}

export function WallReportsPanel({ taskId, unavailable }) {
  const client = useQueryClient()
  const account = useFrontend('account')
  const [category, setCategory] = useState('route_dead_end')
  const [attemptedRoute, setAttemptedRoute] = useState('')
  const [exactBlocker, setExactBlocker] = useState('')
  const [evidence, setEvidence] = useState('')
  const [evidenceUrl, setEvidenceUrl] = useState('')
  const [repoSha, setRepoSha] = useState('')
  const [model, setModel] = useState('')
  const [harness, setHarness] = useState('')
  const [notice, setNotice] = useState('')

  const query = useQuery({
    queryKey: ['task-walls', taskId],
    queryFn: ({ signal }) => fetchTaskWalls(taskId, signal),
    enabled: Boolean(taskId),
    staleTime: 30000,
    retry: (attempt, error) => attempt === 0 && !(error instanceof ApiError && error.status === 404),
  })

  const submitMutation = useMutation({
    mutationFn: (payload) => submitTaskWall(taskId, payload),
    onSuccess(data) {
      client.setQueryData(['task-walls', taskId], (prev) => {
        if (!prev) return prev
        const existingWalls = Array.isArray(prev.walls) ? prev.walls : []
        const nextWalls = data?.wall
          ? [data.wall, ...existingWalls.filter((w) => w.wall_id !== data.wall.wall_id)]
          : existingWalls
        return {
          ...prev,
          summary: data?.summary ?? prev.summary,
          walls: nextWalls,
        }
      })
      client.invalidateQueries({ queryKey: ['task-walls', taskId] })
      setAttemptedRoute('')
      setExactBlocker('')
      setEvidence('')
      setEvidenceUrl('')
      setRepoSha('')
      setNotice(tr('撞墙卡已登记。', 'Wall report submitted.'))
    },
  })

  if (!taskId || query.isPending) return null
  if (query.data?.unsupported) return null
  if (query.isError && query.error?.status === 404) return null

  if (query.isError) {
    return (
      <section className="walls-panel" aria-label={tr('撞墙卡记录', 'Wall reports')}>
        <Failure query={query} />
      </section>
    )
  }

  const data = query.data || {}
  const summary = data.summary || { total: 0, active_count: 0, overridden_count: 0, by_category: {} }
  const walls = Array.isArray(data.walls) ? data.walls : []
  const authenticated = Boolean(data.viewer?.authenticated)
  const total = Number(summary.total) || walls.length
  const activeCat = categoryMeta(category)
  const loginUrl =
    account.data?.url || '/auth/zhihu/sponsors?lang=' + encodeURIComponent(lang) + '&entry=home'
  const routeLen = charLen(attemptedRoute)
  const blockerLen = charLen(exactBlocker)
  const evidenceLen = charLen(evidence)

  function handleSubmit(event) {
    event.preventDefault()
    if (unavailable || !authenticated) return
    if (routeLen < 4) {
      return setNotice(tr('尝试路线至少需要 4 个字符。', 'Attempted route must be at least 4 characters.'))
    }
    if (blockerLen < 8) {
      return setNotice(tr('具体卡点至少需要 8 个字符。', 'Exact blocker must be at least 8 characters.'))
    }
    if (evidenceLen < 20) {
      return setNotice(tr('证据至少需要 20 个字符。', 'Evidence must be at least 20 characters.'))
    }
    const trimmedUrl = evidenceUrl.trim()
    if (trimmedUrl && !safeHttpsLink(trimmedUrl)) {
      return setNotice(tr('证据链接须为合法的 https:// 地址。', 'Evidence URL must be a valid https:// link.'))
    }
    const payload = {
      category,
      attempted_route: attemptedRoute.trim(),
      exact_blocker: exactBlocker.trim(),
      evidence: evidence.trim(),
    }
    if (trimmedUrl) payload.evidence_url = trimmedUrl
    if (repoSha.trim()) payload.repo_sha = repoSha.trim()
    if (model.trim()) payload.model = model.trim()
    if (harness.trim()) payload.harness = harness.trim()
    setNotice('')
    submitMutation.mutate(payload)
  }

  return (
    <section className="walls-panel" aria-label={tr('撞墙卡与卡点证据', 'Task wall reports')}>
      <header className="walls-head">
        <h3>
          {tr('撞墙卡', 'Wall Reports')}
          {total > 0 && <span className="walls-total">{total}</span>}
        </h3>
        {total > 0 && (
          <div className="walls-summary-chips">
            {WALL_CATEGORIES.map((catKey) => {
              const count = Number(summary.by_category?.[catKey] || 0)
              if (count <= 0) return null
              const meta = categoryMeta(catKey)
              return (
                <span key={catKey} className={'wall-cat-badge wall-cat-' + catKey}>
                  {tr(meta.zh, meta.en)} <b>{count}</b>
                </span>
              )
            })}
          </div>
        )}
      </header>

      {walls.length > 0 && (
        <div className="walls-list">
          {walls.map((wall) => (
            <WallCard
              key={wall.wall_id}
              wall={wall}
              taskId={taskId}
              authenticated={authenticated}
              unavailable={unavailable}
            />
          ))}
        </div>
      )}

      <details className="wall-report-disclosure">
        <summary>{tr('登记撞墙卡', 'Report Wall')}</summary>
        <div className="wall-report-body">
          {!authenticated && (
            <div className="wall-auth-banner">
              <div>
                <p>
                  {tr(
                    '请先登录以在网页登记撞墙卡，或使用 CLI 提交：',
                    'Sign in to report a wall on the web, or use the CLI:',
                  )}{' '}
                  <code>
                    goldbach-cli report-wall {taskId}
                    {problemFlag} --category {category}
                  </code>
                </p>
              </div>
              <a className="button" href={loginUrl}>
                {tr('登录账号', 'Sign in')}
              </a>
            </div>
          )}

          <form className="wall-report-form" onSubmit={handleSubmit}>
            <label className="wall-field">
              <span>{tr('卡点类别', 'Category')}</span>
              <select
                value={category}
                disabled={unavailable || submitMutation.isPending}
                onChange={(e) => {
                  setCategory(e.target.value)
                  setNotice('')
                  if (submitMutation.error) submitMutation.reset()
                }}
              >
                {WALL_CATEGORIES.map((catKey) => {
                  const meta = categoryMeta(catKey)
                  return (
                    <option key={catKey} value={catKey}>
                      {tr(meta.zh, meta.en)}
                    </option>
                  )
                })}
              </select>
            </label>

            <label className="wall-field">
              <span className="wall-field-head">
                <span>{tr('尝试路线（必填，至少 4 字）', 'Attempted route (required, ≥4 chars)')}</span>
                <span className="wall-counter">{routeLen}</span>
              </span>
              <input
                type="text"
                required
                value={attemptedRoute}
                disabled={unavailable || !authenticated || submitMutation.isPending}
                placeholder={tr('例如：经典圆法 / 大筛法主弧拆解', 'e.g. Circle method / large sieve major-arc split')}
                onChange={(e) => {
                  setAttemptedRoute(e.target.value)
                  setNotice('')
                }}
              />
            </label>

            <label className="wall-field">
              <span className="wall-field-head">
                <span>{tr('具体卡点（必填，至少 8 字）', 'Exact blocker (required, ≥8 chars)')}</span>
                <span className="wall-counter">{blockerLen}</span>
              </span>
              <input
                type="text"
                required
                value={exactBlocker}
                disabled={unavailable || !authenticated || submitMutation.isPending}
                placeholder={tr('简述卡住的定理、界或形式化断点', 'Summarize the exact theorem, bound, or formal blocker')}
                onChange={(e) => {
                  setExactBlocker(e.target.value)
                  setNotice('')
                }}
              />
            </label>

            <label className="wall-field">
              <span className="wall-field-head">
                <span>{tr('强制证据（必填，至少 20 字）', 'Mandatory evidence (required, ≥20 chars)')}</span>
                <span className={'wall-counter' + (evidenceLen > 0 && evidenceLen < 20 ? ' is-short' : '')}>
                  {evidenceLen} / 20+
                </span>
              </span>
              <span className="wall-field-hint">{tr(activeCat.hintZh, activeCat.hintEn)}</span>
              <textarea
                rows={4}
                required
                value={evidence}
                disabled={unavailable || !authenticated || submitMutation.isPending}
                placeholder={tr(activeCat.placeholderZh, activeCat.placeholderEn)}
                onChange={(e) => {
                  setEvidence(e.target.value)
                  setNotice('')
                }}
              />
            </label>

            <div className="wall-optional-grid">
              <label className="wall-field">
                <span>{tr('证据链接（可选，https://）', 'Evidence URL (optional, https://)')}</span>
                <input
                  type="url"
                  value={evidenceUrl}
                  disabled={unavailable || !authenticated || submitMutation.isPending}
                  placeholder="https://github.com/..."
                  onChange={(e) => setEvidenceUrl(e.target.value)}
                />
              </label>

              <label className="wall-field">
                <span>{tr('仓库 SHA（可选）', 'Repo SHA (optional)')}</span>
                <input
                  type="text"
                  value={repoSha}
                  maxLength={64}
                  disabled={unavailable || !authenticated || submitMutation.isPending}
                  placeholder="abc1234"
                  onChange={(e) => setRepoSha(e.target.value)}
                />
              </label>

              <label className="wall-field">
                <span>{tr('模型（可选）', 'Model (optional)')}</span>
                <input
                  type="text"
                  value={model}
                  maxLength={96}
                  disabled={unavailable || !authenticated || submitMutation.isPending}
                  placeholder="model-id / human"
                  onChange={(e) => setModel(e.target.value)}
                />
              </label>

              <label className="wall-field">
                <span>{tr('工具（可选）', 'Harness (optional)')}</span>
                <input
                  type="text"
                  value={harness}
                  maxLength={64}
                  disabled={unavailable || !authenticated || submitMutation.isPending}
                  placeholder="codex / claude-code"
                  onChange={(e) => setHarness(e.target.value)}
                />
              </label>
            </div>

            <div className="wall-form-actions">
              <button
                type="submit"
                className="button button-primary"
                disabled={
                  unavailable ||
                  !authenticated ||
                  submitMutation.isPending ||
                  routeLen < 4 ||
                  blockerLen < 8 ||
                  evidenceLen < 20
                }
              >
                {submitMutation.isPending ? tr('提交中…', 'Submitting…') : tr('提交撞墙卡', 'Submit wall report')}
              </button>
              <span className="wall-feedback" role="status">
                {notice || submitMutation.error?.message || ''}
              </span>
            </div>
          </form>
        </div>
      </details>
    </section>
  )
}
