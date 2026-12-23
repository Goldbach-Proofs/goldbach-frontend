import { useMemo } from 'react'
import { useFrontend } from '../../hooks'
import { topic } from '../../js/config.mjs'
import { deskProfile } from './profile'

export function useDesk() {
  const site = useFrontend('site')
  const desk = useFrontend('desks/' + (topic || 'goldbach'))
  const profile = useMemo(() => deskProfile(desk.data), [desk.data])
  return { site, desk, profile }
}
