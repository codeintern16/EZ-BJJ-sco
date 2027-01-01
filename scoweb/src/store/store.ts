import {
  createMatch,
  DEFAULT_DURATION_MS,
  interruptMatch,
  MAX_DURATION_MS,
  MIN_DURATION_MS,
  reduceMatch,
  type Match,
  type MatchAction,
  type Now,
} from '../domain/match'
import { elapsedAt, remainingAt } from '../domain/timer'
import {
  BOUT_DURATION_KEY,
  fromSnapshot,
  parseRecords,
  parseSnapshot,
  QUICK_KEYS,
  toSnapshot,
  TREE_KEY,
  type MatchRecord,
  type Method,
  type Outcome,
  type ReadResult,
  type StoreKeys,
} from './storage'

/** 頁面中斷超過這個時間就不自動繼續計時 */
export const RESUME_LIMIT_MS = 10_000
const HEARTBEAT_MS = 1_000

/** viewer：只讀；waiting：另一分頁正在操作；controller：可操作並寫入 */
export type Role = 'viewer' | 'waiting' | 'controller'

export interface State {
  match: Match
  records: MatchRecord[]
  /** 賽程場次已放棄，等待重新開始 */
  abandoned: boolean
  role: Role
  /** 給裁判看的一次性訊息 */
  notice: string | null
  /** 保存失敗，資料只存在於這個頁面 */
  saveError: boolean
}

export interface StoreDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  now: () => Now
  keys?: StoreKeys
  /** 賽程中的一場。只打一次，結束後保留結果，不會開新比賽 */
  bout?: { id: string; names: () => Match['names'] }
}

/** 由結果還原比賽，停在結束當下 */
function matchFromRecord(record: MatchRecord): Match {
  const { names, log, durationMs, elapsedMs, boutId } = record
  const status = elapsedMs >= durationMs ? 'ended' : elapsedMs > 0 ? 'paused' : 'idle'
  const match: Match = { names, log, timer: { status, durationMs, elapsedMs, anchor: null } }
  return boutId === undefined ? match : { ...match, boutId }
}

export type Store = ReturnType<typeof createStore>

export function createStore({ storage, now, keys = QUICK_KEYS, bout }: StoreDeps) {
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

  const freshMatch = (durationMs?: number): Match => {
    if (!bout) return createMatch(durationMs)
    const last = Number(get(BOUT_DURATION_KEY))
    const valid = Number.isInteger(last) && last >= MIN_DURATION_MS && last <= MAX_DURATION_MS
    return { ...createMatch(valid ? last : DEFAULT_DURATION_MS), names: bout.names(), boutId: bout.id }
  }
  const loadRecords = (): MatchRecord[] => {
    const result = parseRecords(get(keys.records))
    return result.status === 'ok' ? result.value : []
  }
  const loadMatch = (): Match => {
    const record = bout && loadRecords()[0]
    if (record) return matchFromRecord(record)
    const result = parseSnapshot(get(keys.current))
    return result.status === 'ok' ? fromSnapshot(result.value, now()).match : freshMatch()
  }

  let state: State = {
    match: loadMatch(),
    records: loadRecords(),
    abandoned: false,
    role: 'viewer',
    notice: null,
    saveError: false,
  }

  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch }
    listeners.forEach((l) => l())
  }

  const saveMatch = (match: Match) => {
    // 賽程場次放棄或結束後，不再留下「進行中」的資料
    if (bout && (state.abandoned || state.records.length > 0)) return
    const t = now()
    lastSave = t.mono
    const saveError = !put(keys.current, toSnapshot(match, t))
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
      const current = parseSnapshot(get(keys.current))
      const records = parseRecords(get(keys.records))
      const notices = [backup(keys.current, current), backup(keys.records, records)]
      const finished = bout && records.status === 'ok' && records.value[0]
      let match = finished ? matchFromRecord(finished) : freshMatch()
      if (!finished && current.status === 'ok') {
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
      if (bout && action.type === 'setDuration') put(BOUT_DURATION_KEY, match.timer.durationMs)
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

    /** 先寫入比賽紀錄，成功後才結束；失敗時保留目前比賽。臨時計分接著開新比賽。 */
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
        ...(final.boutId === undefined ? {} : { boutId: final.boutId }),
      }
      const records = bout ? [record] : [record, ...state.records]
      if (!put(keys.records, records)) {
        set({ saveError: true })
        return false
      }
      if (bout) {
        set({ match: matchFromRecord(record), records, notice: null })
        storage.removeItem(keys.current)
        return true
      }
      const next = createMatch(final.timer.durationMs)
      set({ match: next, records, notice: '比賽已儲存。' })
      saveMatch(next)
      return true
    },
    discard() {
      if (!isController()) return
      const next = freshMatch(state.match.timer.durationMs)
      set({ match: next, notice: null, abandoned: bout !== undefined })
      if (bout) storage.removeItem(keys.current)
      else saveMatch(next)
    },
    deleteRecord(id: string) {
      if (!isController()) return
      const records = state.records.filter((r) => r.id !== id)
      if (put(keys.records, records)) set({ records })
      else set({ saveError: true })
    },

    /** 放棄後重新開始同一場 */
    restart() {
      if (!isController() || !state.abandoned) return
      const match = freshMatch()
      set({ match, abandoned: false })
      saveMatch(match)
    },
    /** 撤回賽程場次的結果，並把比分與計時還原到計分板。 */
    reopen(): boolean {
      const record = bout && state.records[0]
      if (!isController() || !record) return false
      const match = matchFromRecord(record)
      // 先存計分板再刪結果；兩者同時存在時以結果為準，中途失敗也不會遺失
      if (!put(keys.current, toSnapshot(match, now()))) {
        set({ saveError: true })
        return false
      }
      storage.removeItem(keys.records)
      set({ match, records: [], notice: null })
      return true
    },

    dismissNotice() {
      set({ notice: null })
    },

    /** 其他分頁寫入時同步 */
    sync(key: string | null) {
      const own = key === null || key === keys.current || key === keys.records
      // 場次尚未開始時，名字會跟著比賽樹變動
      if (own || (bout && key === TREE_KEY && !isController())) set({ match: loadMatch(), records: loadRecords() })
    },
  }
}
