import { useMemo } from 'react'
import { useFrontend } from '../../hooks'
import { topic } from '../../js/config.mjs'
import { deskProfile } from './profile'

// Let the page read the result fields together. Tracking only desk.data
// before the lazy page mounts would miss an early error with no data.
export function useDeskQueries() {
  const site = useFrontend('site')
  const desk = useFrontend('desks/' + (topic || 'goldbach'))
  return { site, desk }
}

export function useDeskProfile(data) {
  return useMemo(() => deskProfile(data), [data])
}
