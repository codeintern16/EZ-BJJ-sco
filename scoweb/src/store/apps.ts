import type { Now } from '../domain/match'
import { playBuzzer } from '../ui/sound'
import { createControl, type Control } from './control'
import { BOUT_PREFIX, boutKeys, QUICK_KEYS, TREE_KEY } from './storage'
import { createStore, type Store } from './store'
import { createTreeStore, readyNames, type TreeStore } from './treeStore'

export interface MatchApp {
  store: Store
  control: Control
}

/** 背景工作：計時、保存、鈴聲。切換頁面時持續運作，直到分頁關閉。 */
function runInBackground(store: Store): () => void {
  const id = setInterval(() => store.tick(), 100)
  const flush = () => store.flush()
  let previous = store.getState().match.timer.status
  const unsubscribe = store.subscribe(() => {
    const { match, role } = store.getState()
    const { status } = match.timer
    if (role === 'controller' && previous === 'running' && status === 'ended') playBuzzer()
    previous = status
  })
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', flush)
  return () => {
    clearInterval(id)
    unsubscribe()
    window.removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', flush)
  }
}

export type Apps = ReturnType<typeof createApps>

/** 臨時計分、比賽樹、賽程中的每一場，各有自己的資料與操作權，互不影響。 */
export function createApps(local: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const now = (): Now => ({ mono: performance.now(), wall: Date.now() })
  const stops: (() => void)[] = []
  let tree: TreeStore | undefined

  // storage 事件只通知「其他」分頁，所以同一分頁內寫入場次時要自己通知比賽樹
  const notifyTree = (key: string) => {
    if (key.startsWith(BOUT_PREFIX)) tree?.sync()
  }
  const storage = {
    getItem: (k: string) => local.getItem(k),
    setItem(k: string, v: string) {
      local.setItem(k, v)
      notifyTree(k)
    },
    removeItem(k: string) {
      local.removeItem(k)
      notifyTree(k)
    },
  }

  const treeStore = createTreeStore({ storage, now })
  tree = treeStore
  const quickStore = createStore({ storage, now, keys: QUICK_KEYS })
  const quick: MatchApp = { store: quickStore, control: createControl(quickStore, 'bjj-scoreboard-referee') }
  stops.push(runInBackground(quickStore))
  const bouts = new Map<string, MatchApp>()

  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === TREE_KEY || e.key.startsWith(BOUT_PREFIX)) treeStore.sync()
    quickStore.sync(e.key)
    bouts.forEach((b) => b.store.sync(e.key))
  }
  window.addEventListener('storage', onStorage)
  stops.push(() => window.removeEventListener('storage', onStorage))

  return {
    quick,
    tree: { store: treeStore, control: createControl(treeStore, 'bjj-scoreboard-tree') },
    /** 取得某一場的資料，第一次使用時才建立 */
    bout(bracketId: string, boutId: string): MatchApp {
      const key = `${bracketId}:${boutId}`
      let app = bouts.get(key)
      if (!app) {
        const store = createStore({
          storage,
          now,
          keys: boutKeys(bracketId, boutId),
          bout: {
            id: boutId,
            names: () => readyNames(treeStore.getState(), boutId) ?? { blue: '', white: '' },
          },
        })
        app = { store, control: createControl(store, `bjj-scoreboard-bout-${key}`) }
        bouts.set(key, app)
        stops.push(runInBackground(store))
      }
      return app
    },
    dispose() {
      stops.forEach((stop) => stop())
    },
  }
}
