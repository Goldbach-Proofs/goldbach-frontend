import { BATTLE_RARITIES } from '../../js/tasks.mjs'

// The public gateway already serves the desk at /. Keep existing fragments
// addressable, including the map renderer’s #route= links.
const aliases = {
  try: 'top',
  'research-overview': 'top',
  'stage-results-news': 'updates',
  'story-news-title': 'updates',
  'stage-news-dialog': 'updates',
  roadmap: 'research-story',
  'hua-birmingham': 'research-story',
  'story-title': 'research-story',
  'share-card': 'top',
  rankings: 'top',
  'site-rankings': 'top',
  donations: 'top',
  'verification-log': 'records',
  'desk-activity': 'community',
  'core-team': 'groups',
  'qq-discussion': 'groups',
  'wechat-discussion': 'groups',
  participation: 'join',
  'prompt-help': 'join',
  'proofmesh-prompt': 'join',
  'elastic-verification-rollout': 'contribute',
  'lemma-search': 'library',
}
const sections = new Set([
  'top',
  'lemmas',
  'library',
  'status',
  'updates',
  'research-story',
  'community',
  'records',
  'partners',
  'join',
  'contribute',
  'groups',
])
export function deskSection(hash, search = '', walls = []) {
  if (hash.startsWith('#route=')) return 'lemmas'
  const name = hash.slice(1).split('?')[0]
  if (sections.has(name)) return name
  if (Object.hasOwn(aliases, name)) return aliases[name]
  if (name && walls.some((w) => w.id === name)) return 'partners'
  return new URLSearchParams(search).get('lemma') ? 'library' : 'top'
}

const states = new Set(['all', 'available', 'open', 'target', 'progress', 'proved'])
export function libraryParams(hash) {
  const params = new URLSearchParams(hash.startsWith('#library?') ? hash.slice(9) : '')
  const state = params.get('state')
  const page = Number(params.get('page'))
  const rarity = params.get('rarity')
  return {
    q: (params.get('q') || '').slice(0, 500),
    state: states.has(state) ? state : 'all',
    rarity: BATTLE_RARITIES.includes(rarity) ? rarity : 'all',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    route: (params.get('route') || '').slice(0, 120),
    lemma: params.get('lemma') || null,
  }
}

export function libraryHash({ q, state, page, route, rarity, lemma } = {}) {
  const params = new URLSearchParams()
  if (q) params.set('q', q.slice(0, 500))
  if (state && state !== 'all') params.set('state', state)
  if (route) params.set('route', route)
  if (BATTLE_RARITIES.includes(rarity)) params.set('rarity', rarity)
  if (page > 1) params.set('page', String(page))
  if (lemma) params.set('lemma', lemma)
  return '#library' + (params.size ? '?' + params : '')
}

export const primary = ['top', 'papers', 'my-proofs', 'updates', 'directory', 'workshop', 'ci']
export const groups = {
  lemmas: ['lemmas', 'library', 'status', 'ratings', 'changes'],
  updates: ['updates', 'community', 'records', 'research-story'],
  rankings: ['rankings', 'site-rankings', 'donations', 'partners'],
  join: ['join', 'groups', 'contribute'],
  more: ['directory', 'workshop', 'counterexample', 'ci', 'mcp', 'repository', 'discussions', 'versions'],
}

export function groupOf(page) {
  return Object.keys(groups).find((key) => groups[key].includes(page)) ?? page
}

export function navigation(lang, isDesk) {
  const root = isDesk ? '' : '/?lang=' + lang
  const entries = {}
  // One catalogue serves the navigation, directory and search. Hints describe
  // the next action so that a visitor need not know the site's terminology.
  const hints = {
    top: ['从猜想开始', 'Start with the conjecture'],
    join: ['复制提示词，和 AI 选题', 'Get a prompt for your AI'],
    groups: ['扫码进群，与成员交流', 'Find a discussion group'],
    contribute: ['检查并提交 Lean 证明', 'Check and submit a proof'],
    lemmas: ['追踪证明的依赖关系', 'Trace dependencies'],
    library: ['按题号或条件选题', 'Find a lemma to work on'],
    status: ['查认领、核验和关注', 'Track claims and verification'],
    ratings: ['按社区评价筛选任务', 'Browse community ratings'],
    changes: ['查看哪些路线有改动', 'Review changes to the map'],
    updates: ['读最新突破与原文', 'Read the latest reports'],
    community: ['看谁在做什么题', 'See recent claims and submissions'],
    records: ['查公开裁决与运行记录', 'Inspect public verdicts'],
    'research-story': ['从历史了解难点', 'Learn what remains open'],
    papers: ['浏览论文和摘要', 'Read papers and abstracts'],
    'my-proofs': ['查看我已通过的题目', 'See my accepted proofs'],
    rankings: ['查看哥猜贡献和积分', 'See Goldbach points'],
    'site-rankings': ['比较各研究台的贡献', 'Explore all contributions'],
    donations: ['查阅公开捐赠明细', 'Browse public donations'],
    partners: ['认识项目支持者', 'Meet project supporters'],
    directory: ['切换到其他数学问题', 'Explore other open problems'],
    workshop: ['浏览成员的创意作品', 'Browse community creations'],
    counterexample: ['工坊演示，不作数学判定', 'Workshop demo only'],
    ci: ['前往 CI 查看运行情况', 'Monitor the CI queue'],
    mcp: ['连接协作助手', 'Set up your assistant'],
    repository: ['阅读源码与证明规范', 'Read the code and guidelines'],
    discussions: ['交流方法，接力攻关', 'Share approaches and handoffs'],
    versions: ['查看前端版本差异', 'Compare released versions'],
  }
  function register(id, zh, en, href = root + '#' + id, terms = '') {
    const hint = hints[id][lang === 'zh' ? 0 : 1]
    entries[id] = {
      id,
      label: lang === 'zh' ? zh : en,
      href,
      hint,
      terms: [zh, en, terms, ...hints[id]].join(' ').toLowerCase(),
    }
  }
  register('top', '首页', 'Home')
  register('lemmas', '研究地图', 'Research map', undefined, '研究台 星图 依赖 atlas graph')
  register('library', '引理库', 'Lemma library', undefined, '题库 查题 题目 搜索 选题 search tasks')
  register(
    'status',
    '题目状态',
    'Task status',
    undefined,
    '查进度 查状态 我的关注 认领 占用 回执 等待 查询 进度 跟进 待核验 status watch saved',
  )
  register('ratings', '题目评价', 'Ratings', '/?view=ratings&lang=' + lang)
  register('changes', '路线变更', 'Route changes', '/research-changes?lang=' + lang)
  register('updates', '近期进展', 'Latest results', undefined, '公告 progress')
  register('community', '社区动态', 'Activity', undefined, '认领 提交 live')
  register('records', '核验日志', 'Verification log', undefined, '验证 记录 CI')
  register('research-story', '猜想简史', 'The story', undefined, '陈景润 华罗庚 lecture history')
  register('papers', '科研成果', 'Papers', '/?view=papers&lang=' + lang, '论文 预印本 results')
  register(
    'my-proofs',
    '我的成果',
    'My proofs',
    '/?view=my-proofs&lang=' + lang,
    '我的证明 已通过 题目 成果 accepted proofs',
  )
  register('rankings', '本台贡献榜', 'Desk leaderboard', undefined, '积分 排名 排行 points')
  register('site-rankings', '全站贡献榜', 'Site leaderboard')
  register('donations', '爱发电捐赠榜', 'Afdian donations', undefined, '赞助贡献榜 赞助榜 捐赠记录 捐款榜 supporters')
  register('partners', '合作伙伴', 'Partners', undefined, '赞助 支持 sponsor')
  register('join', '参与研究', 'Participate', undefined, '入门 提示词 proofmesh 加入 agent prompts')
  register('contribute', '提交证明', 'Submit a proof', undefined, 'Lean CLI')
  register('groups', '加入社区', 'Community', undefined, '加群 社区交流 群聊 QQ 微信 中心组 contact groups')
  register('directory', '更多研究', 'More research', '/problems/?lang=' + lang, '更多猜想 More problems')
  register('workshop', '创意工坊', 'Creative workshop', '/community/?lang=' + lang)
  register(
    'counterexample',
    '反例验证器',
    'Counterexample demo',
    '/community/?view=counterexample&lang=' + lang,
  )
  register(
    'discussions',
    'GitHub 讨论区',
    'Discussions',
    'https://github.com/CGandGameEngineLearner/goldbach-proofs/discussions',
  )
  register('ci', '实时判题', 'Live judging', 'https://ci.goldbach.tech/monitor/?tab=worker')
  register('mcp', '接入 AI4S', 'Connect AI4S', 'https://ai4s.dwknowledge.cloud/', 'MCP')
  register('repository', 'GitHub 仓库', 'GitHub', 'https://github.com/CGandGameEngineLearner/goldbach-proofs')
  register('versions', '版本对比', 'Versions', '/versions?lang=' + lang)
  return entries
}
