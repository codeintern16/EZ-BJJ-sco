import { SCORE_KINDS, SIDES, TIMER_OPS, type LogEntry, type Match, type Now, type Side } from '../domain/match'
import { elapsedAt, TIMER_STATUSES } from '../domain/timer'

export const CURRENT_KEY = 'bjj-scoreboard:current'
export const RECORDS_KEY = 'bjj-scoreboard:records'

export const OUTCOMES = { blue: '藍方勝', white: '白方勝', draw: '平手', none: '無結果' } as const
export type Outcome = keyof typeof OUTCOMES
export const METHODS = {
  points: '分數',
  advantages: '優勢',
  penalties: '犯規',
  submission: '降伏',
  decision: '裁判判定',
  disqualification: '取消資格',
  other: '其他',
} as const
export type Method = keyof typeof METHODS

export interface MatchRecord {
  id: string
  /** 結束並儲存的時間（ISO 8601） */
  finishedAt: string
  names: Record<Side, string>
  durationMs: number
  elapsedMs: number
  /** 由裁判選擇，非系統判定 */
  outcome: Outcome
  method: Method | null
  log: LogEntry[]
}

/** 跨頁面保存的比賽。單調時鐘的起點每頁不同，故改存累計時間與保存時刻。 */
interface Snapshot {
  version: 1
  savedAt: number
  match: Match
}

export function toSnapshot(match: Match, now: Now): Snapshot {
  const timer = { ...match.timer, elapsedMs: elapsedAt(match.timer, now.mono), anchor: null }
  return { version: 1, savedAt: now.wall, match: { ...match, timer } }
}

/** 還原比賽；若計時中，補算保存後經過的時間。gapMs 為補算的時間。 */
export function fromSnapshot(snapshot: Snapshot, now: Now): { match: Match; gapMs: number } {
  const { match } = snapshot
  if (match.timer.status !== 'running') return { match, gapMs: 0 }
  const gapMs = Math.max(0, now.wall - snapshot.savedAt)
  return { match: { ...match, timer: { ...match.timer, anchor: now.mono - gapMs } }, gapMs }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isMs = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const oneOf = (list: readonly string[], v: unknown) => typeof v === 'string' && list.includes(v)
const isNames = (v: unknown) => isObj(v) && typeof v.blue === 'string' && typeof v.white === 'string'

function isLogEntry(v: unknown): v is LogEntry {
  if (!isObj(v) || !Number.isInteger(v.id) || !isDate(v.at) || !isMs(v.remainingMs)) return false
  switch (v.type) {
    case 'score':
      return oneOf(SIDES, v.side) && oneOf(SCORE_KINDS, v.kind) && typeof v.undone === 'boolean'
    case 'undo':
      return Number.isInteger(v.targetId)
    case 'timer':
      return oneOf(TIMER_OPS, v.op)
    case 'duration':
      return isMs(v.durationMs)
    case 'rename':
      return oneOf(SIDES, v.side) && typeof v.name === 'string'
    default:
      return false
  }
}
const isLog = (v: unknown) => Array.isArray(v) && v.every(isLogEntry)

function isSnapshot(v: unknown): v is Snapshot {
  if (!isObj(v) || v.version !== 1 || !isMs(v.savedAt) || !isObj(v.match)) return false
  const { names, timer, log } = v.match
  return (
    isNames(names) &&
    isLog(log) &&
    isObj(timer) &&
    oneOf(TIMER_STATUSES, timer.status) &&
    isMs(timer.durationMs) &&
    timer.durationMs > 0 &&
    isMs(timer.elapsedMs) &&
    timer.anchor === null
  )
}

function isRecord(v: unknown): v is MatchRecord {
  return (
    isObj(v) &&
    typeof v.id === 'string' &&
    isDate(v.finishedAt) &&
    isNames(v.names) &&
    isMs(v.durationMs) &&
    isMs(v.elapsedMs) &&
    oneOf(Object.keys(OUTCOMES), v.outcome) &&
    (v.method === null || oneOf(Object.keys(METHODS), v.method)) &&
    isLog(v.log)
  )
}

export type ReadResult<T> = { status: 'ok'; value: T } | { status: 'empty' } | { status: 'corrupt'; raw: string }

function read<T>(raw: string | null, check: (v: unknown) => v is T): ReadResult<T> {
  if (raw === null) return { status: 'empty' }
  try {
    const value: unknown = JSON.parse(raw)
    if (check(value)) return { status: 'ok', value }
  } catch {
    // 不是合法 JSON，視為損毀
  }
  return { status: 'corrupt', raw }
}

export const parseSnapshot = (raw: string | null) => read(raw, isSnapshot)
export const parseRecords = (raw: string | null) =>
  read(raw, (v): v is MatchRecord[] => Array.isArray(v) && v.every(isRecord))
