import { moduleSlot } from '../../components/ModuleSlot'

export const Prelude = moduleSlot(() => import('./GoldbachPrelude'))
export const Leaderboards = moduleSlot(() => import('../../components/Rankings'))
export const Donations = moduleSlot(() => import('../../components/Donations'))
export const ResearchMap = moduleSlot(() => import('../../components/ResearchMap'))
const Records = moduleSlot(() => import('../../components/Records'))
export const sections = {
  status: moduleSlot(() => import('./TaskStatus')),
  library: moduleSlot(() => import('./Library')),
  lemmas: moduleSlot(() => import('../../components/Research')),
  community: Records,
  records: Records,
}

export function prepareHome(hash) {
  Prelude.preload()
  if (hash === '#donations') Donations.preload()
  if (['#rankings', '#site-rankings', '#share-card'].includes(hash)) Leaderboards.preload()
}
