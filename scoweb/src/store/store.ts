import {
  createMatch,
  interruptMatch,
  reduceMatch,
  type Match,
  type MatchAction,
  type Now,
} from '../domain/match'
import { elapsedAt, remainingAt } from '../domain/timer'
import {
  CURRENT_KEY,
  fromSnapshot,
  parseRecords,
  parseSnapshot,
  RECORDS_KEY,
  toSnapshot,
  type MatchRecord,
  type Method,
  type Outcome,
  type ReadResult,
} from './storage'

/** 頁面中斷超過這個時間就不自動繼續計時 */
export const RESUME_LIMIT_MS = 10_000
const HEARTBEAT_MS = 1_000

/** viewer：只讀；waiting：另一分頁正在操作；controller：可操作並寫入 */
export type Role = 'viewer' | 'waiting' | 'controller'

export interface State {
  match: Match
  records: MatchRecord[]
  role: Role
  /** 給裁判看的一次性訊息 */
  notice: string | null
  /** 保存失敗，資料只存在於這個頁面 */
  saveError: boolean
}

export interface StoreDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  now: () => Now
}

export type Store = ReturnType<typeof createStore>

export function createStore({ storage, now }: StoreDeps) {
  let lastSave = -Infinity
  const listeners = new Set<() => void>()

  const get = (key: string): string | null => {
    try {
      return storage.getItem(key)
    } catch {
      return null
    }
  }
  const put = (key: string, value: unknown): boolean => {
    try {
      storage.setItem(key, JSON.stringify(value))
      return true
    } catch {
      return false
    }
  }

  const loadMatch = (): Match => {
    const result = parseSnapshot(get(CURRENT_KEY))
    return result.status === 'ok' ? fromSnapshot(result.value, now()).match : createMatch()
  }
  const loadRecords = (): MatchRecord[] => {
    const result = parseRecords(get(RECORDS_KEY))
    return result.status === 'ok' ? result.value : []
  }

  let state: State = {
    match: loadMatch(),
    records: loadRecords(),
    role: 'viewer',
    notice: null,
    saveError: false,
  }

  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch }
    listeners.forEach((l) => l())
  }

  const saveMatch = (match: Match) => {
    const t = now()
    lastSave = t.mono
    const saveError = !put(CURRENT_KEY, toSnapshot(match, t))
    if (saveError !== state.saveError) set({ saveError })
  }

  const isController = () => state.role === 'controller'

  /** 損毀的資料先另存，避免被新資料覆寫 */
  const backup = (key: string, result: ReadResult<unknown>): string | null => {
    if (result.status !== 'corrupt') return null
    const backupKey = `${key}:corrupt-${now().wall}`
    try {
      storage.setItem(backupKey, result.raw)
      return `部分保存資料無法讀取，原始內容已備份到 localStorage「${backupKey}」。`
    } catch {
      return '部分保存資料無法讀取，且無法備份。'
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

    /** 取得操作權。takeover 表示從仍在執行的分頁接手，因此計時不中斷。 */
    acquire(takeover: boolean) {
      if (isController()) return
      const t = now()
      const current = parseSnapshot(get(CURRENT_KEY))
      const records = parseRecords(get(RECORDS_KEY))
      const notices = [backup(CURRENT_KEY, current), backup(RECORDS_KEY, records)]
      let match = createMatch()
      if (current.status === 'ok') {
        const restored = fromSnapshot(current.value, t)
        match = restored.match
        if (!takeover && restored.gapMs > RESUME_LIMIT_MS) {
          match = interruptMatch(current.value.match, t)
          notices.push('頁面中斷超過 10 秒，計時已停在最後保存的時間。請確認後按「繼續」。')
        }
      }
      set({
        match,
        records: records.status === 'ok' ? records.value : [],
        role: 'controller',
        notice: notices.filter(Boolean).join(' ') || null,
      })
      saveMatch(match)
    },
    wait() {
      if (state.role !== 'waiting') set({ role: 'waiting' })
    },

    dispatch(action: MatchAction) {
      if (!isController()) return
      const match = reduceMatch(state.match, action, now())
      if (match === state.match) return
      set({ match })
      saveMatch(match)
    },

    /** 定期呼叫：判斷時間到，並每秒保存一次計時 */
    tick() {
      if (!isController() || state.match.timer.status !== 'running') return
      const { mono } = now()
      if (remainingAt(state.match.timer, mono) <= 0) this.dispatch({ type: 'expire' })
      else if (mono - lastSave >= HEARTBEAT_MS) saveMatch(state.match)
    },
    flush() {
      if (isController()) saveMatch(state.match)
    },

    /** 先寫入比賽紀錄，成功後才開新比賽；失敗時保留目前比賽。 */
    finish(outcome: Outcome, method: Method | null): boolean {
      if (!isController()) return false
      const t = now()
      const { match } = state
      // 仍在計時就先停錶，讓紀錄完整
      const final = reduceMatch(match, { type: 'pause' }, t)
      const record: MatchRecord = {
        id: `${t.wall}-${Math.random().toString(36).slice(2, 8)}`,
        finishedAt: new Date(t.wall).toISOString(),
        names: final.names,
        durationMs: final.timer.durationMs,
        elapsedMs: Math.round(elapsedAt(final.timer, t.mono)),
        outcome,
        method,
        log: final.log,
      }
      const records = [record, ...state.records]
      if (!put(RECORDS_KEY, records)) {
        set({ saveError: true })
        return false
      }
      const next = createMatch(final.timer.durationMs)
      set({ match: next, records, notice: '比賽已儲存。' })
      saveMatch(next)
      return true
    },
    discard() {
      if (!isController()) return
      const next = createMatch(state.match.timer.durationMs)
      set({ match: next, notice: null })
      saveMatch(next)
    },
    deleteRecord(id: string) {
      if (!isController()) return
      const records = state.records.filter((r) => r.id !== id)
      if (put(RECORDS_KEY, records)) set({ records })
      else set({ saveError: true })
    },
    dismissNotice() {
      set({ notice: null })
    },

    /** 其他分頁寫入時同步 */
    sync(key: string | null) {
      if (key === null || key === CURRENT_KEY) set({ match: loadMatch() })
      if (key === null || key === RECORDS_KEY) set({ records: loadRecords() })
    },
  }
}
