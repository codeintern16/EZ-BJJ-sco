import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { remainingAt, type Timer } from '../domain/timer'
import type { Control } from '../store/control'
import type { Store } from '../store/store'

export const AppContext = createContext<{ store: Store; control: Control } | null>(null)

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
export type Route = 'referee' | 'display' | 'records'
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash)
  if (hash === '#/display') return 'display'
  if (hash === '#/records') return 'records'
  return 'referee'
}
