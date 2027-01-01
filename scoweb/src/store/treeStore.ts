import { buildRounds, resultsOf, unplaced, playerLabel, type Bout, type Bracket, type Results } from '../domain/bracket'
import type { Match, Now } from '../domain/match'
import type { Role } from './store'
import { boutKeys, fromSnapshot, parseBracket, parseRecords, parseSnapshot, TREE_KEY, type MatchRecord } from './storage'

export interface BoutState {
  /** 進行中的比賽；未開始或已有結果時為 null */
  match: Match | null
  record: MatchRecord | null
}

export interface TreeState {
  bracket: Bracket | null
  /** 只含已開始或已完成的場次 */
  bouts: ReadonlyMap<string, BoutState>
  rounds: Bout[][]
  role: Role
  notice: string | null
  saveError: boolean
}

export type TreeStore = ReturnType<typeof createTreeStore>

const allBoutIds = (bracket: Bracket) => buildRounds(bracket, new Map()).flat().map((b) => b.id)

/**
 * 比賽樹。只寫入名單與位置；各場的狀態由各自的分頁寫入，這裡只讀取並推算晉級，
 * 因此多場同時存檔也不會互相覆寫。
 */
export function createTreeStore({ storage, now }: { storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>; now: () => Now }) {
  const listeners = new Set<() => void>()
  const get = (key: string) => {
    try {
      return storage.getItem(key)
    } catch {
      return null
    }
  }

  const load = (): Pick<TreeState, 'bracket' | 'bouts' | 'rounds'> => {
    const parsed = parseBracket(get(TREE_KEY))
    const bracket = parsed.status === 'ok' ? parsed.value : null
    const bouts = new Map<string, BoutState>()
    for (const id of bracket ? allBoutIds(bracket) : []) {
      const keys = boutKeys(bracket!.id, id)
      const records = parseRecords(get(keys.records))
      const record = (records.status === 'ok' && records.value[0]) || null
      const current = parseSnapshot(get(keys.current))
      const match = !record && current.status === 'ok' ? fromSnapshot(current.value, now()).match : null
      if (record || match) bouts.set(id, { match, record })
    }
    const records = [...bouts.values()].flatMap((b) => b.record ?? [])
    return { bracket, bouts, rounds: bracket ? buildRounds(bracket, resultsOf(records)) : [] }
  }

  let state: TreeState = { ...load(), role: 'viewer', notice: null, saveError: false }
  const set = (patch: Partial<TreeState>) => {
    state = { ...state, ...patch }
    listeners.forEach((l) => l())
  }
  const save = (bracket: Bracket): boolean => {
    try {
      storage.setItem(TREE_KEY, JSON.stringify(bracket))
      set({ ...load(), saveError: false })
      return true
    } catch {
      set({ saveError: true })
      return false
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    acquire() {
      if (state.role === 'controller') return
      const raw = get(TREE_KEY)
      let notice: string | null = null
      if (parseBracket(raw).status === 'corrupt') {
        const backupKey = `${TREE_KEY}:corrupt-${now().wall}`
        try {
          storage.setItem(backupKey, raw!)
          notice = `賽程資料無法讀取，原始內容已備份到 localStorage「${backupKey}」。`
        } catch {
          notice = '賽程資料無法讀取，且無法備份。'
        }
      }
      set({ ...load(), role: 'controller', notice })
    },
    wait() {
      if (state.role !== 'waiting') set({ role: 'waiting' })
    },
    dismissNotice() {
      set({ notice: null })
    },

    /**
     * 調整選手位置；回傳是否有改變。以最新資料計算，因為其他分頁可能剛開始一場。
     * 有場次開始後要先解除鎖定。
     */
    edit(change: (bracket: Bracket, results: Results, started: ReadonlySet<string>) => Bracket): boolean {
      if (state.role !== 'controller') return false
      const { bracket, bouts } = load()
      if (!bracket || (bouts.size > 0 && !bracket.unlocked)) {
        set(load())
        return false
      }
      const records = [...bouts.values()].flatMap((b) => b.record ?? [])
      const next = change(bracket, resultsOf(records), new Set(bouts.keys()))
      return next !== bracket && save(next)
    },
    /** 解除或重新鎖定。還有人沒排入時不能鎖定。 */
    setUnlocked(unlocked: boolean) {
      const { bracket } = load()
      if (state.role !== 'controller' || !bracket) return
      if (!unlocked && unplaced(bracket).length > 0) return
      save({ ...bracket, unlocked })
    },
    /** 換成新的賽程，並刪除舊賽程的結果。有場次進行中時拒絕。 */
    replace(bracket: Bracket): boolean {
      if (state.role !== 'controller') return false
      const old = load()
      if ([...old.bouts.values()].some((b) => b.match)) {
        set(old)
        return false
      }
      if (!save(bracket)) return false
      // 每份賽程有自己的代號，舊結果不會套到新名單；這裡只是清理空間
      for (const id of old.bracket ? allBoutIds(old.bracket) : []) {
        const keys = boutKeys(old.bracket!.id, id)
        storage.removeItem(keys.current)
        storage.removeItem(keys.records)
      }
      return true
    },

    /** 任何分頁寫入賽程相關資料時更新 */
    sync() {
      set(load())
    },
  }
}

/** 全部選手排完、沒有解除鎖定，且雙方都已確定，才能開始；回傳雙方顯示名稱 */
export function readyNames(state: Pick<TreeState, 'bracket' | 'rounds'>, boutId: string): Match['names'] | null {
  const bout = state.rounds.flat().find((b) => b.id === boutId)
  if (!state.bracket || state.bracket.unlocked || unplaced(state.bracket).length > 0) return null
  if (bout?.blue.type !== 'player' || bout.white.type !== 'player') return null
  return { blue: playerLabel(bout.blue.player), white: playerLabel(bout.white.player) }
}
