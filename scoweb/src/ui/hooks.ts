import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { remainingAt, type Timer } from '../domain/timer'
import type { MatchApp } from '../store/apps'

export const AppContext = createContext<MatchApp | null>(null)

/** 目前這個計分板：臨時計分或賽程中的某一場 */
export function useApp() {
  const app = useContext(AppContext)
  if (!app) throw new Error('AppContext 未提供')
  const state = useSyncExternalStore(app.store.subscribe, app.store.getState)
  return { ...app, state }
}

/** 目前剩餘時間。interval 只觸發重繪，時間由單調時鐘的差值算出。 */
export function useRemaining(timer: Timer): number {
  const [mono, setMono] = useState(() => performance.now())
  const running = timer.anchor !== null
  useEffect(() => {
    if (!running) return
    const update = () => setMono(performance.now())
    update()
    const id = setInterval(update, 100)
    return () => clearInterval(id)
  }, [running])
  return remainingAt(timer, mono)
}

const subscribeHash = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}
export type Route =
  | { page: 'quick' | 'display' | 'records' | 'tree' }
  | { page: 'bout' | 'boutDisplay'; bracketId: string; boutId: string }

const PAGES: Record<string, Route> = {
  '#/display': { page: 'display' },
  '#/records': { page: 'records' },
  '#/bracket': { page: 'tree' },
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash)
  return useMemo(() => {
    const [, bracketId, kind, boutId] = /^#\/bracket\/(\w+)\/(bout|display)\/(\d+-\d+)$/.exec(hash) ?? []
    if (bracketId && boutId) return { page: kind === 'bout' ? 'bout' : 'boutDisplay', bracketId, boutId }
    return PAGES[hash] ?? { page: 'quick' }
  }, [hash])
}
