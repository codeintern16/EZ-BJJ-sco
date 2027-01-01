import { createTimer, elapsedAt, remainingAt, type Timer } from './timer'

export type Side = 'blue' | 'white'
export const SIDES: readonly Side[] = ['blue', 'white']
export const SIDE_LABEL: Record<Side, string> = { blue: '藍方', white: '白方' }

export const SCORE_RULES = {
  takedown: { label: '摔倒', points: 2 },
  sweep: { label: '掃技', points: 2 },
  kneeOnBelly: { label: '膝壓制', points: 2 },
  guardPass: { label: '過腿', points: 3 },
  mount: { label: '騎乘', points: 4 },
  backControl: { label: '背部控制', points: 4 },
} as const

export type PointKind = keyof typeof SCORE_RULES
export type ScoreKind = PointKind | 'advantage' | 'penalty' | 'disqualification'
export const POINT_KINDS = Object.keys(SCORE_RULES) as PointKind[]
export const SCORE_KINDS: readonly ScoreKind[] = [...POINT_KINDS, 'advantage', 'penalty', 'disqualification']

export function scoreLabel(kind: ScoreKind): string {
  if (kind === 'advantage') return '優勢 +1'
  if (kind === 'penalty') return '犯規 1 次'
  if (kind === 'disqualification') return '取消資格（DQ）'
  return `${SCORE_RULES[kind].label} +${SCORE_RULES[kind].points}`
}

export const TIMER_OPS = ['start', 'pause', 'resume', 'reset', 'end', 'interrupted'] as const
export type TimerOp = (typeof TIMER_OPS)[number]

interface EntryBase {
  /** 同一場比賽內遞增的序號 */
  id: number
  /** 操作當下的系統時間（ISO 8601），僅供紀錄 */
  at: string
  /** 操作當下的比賽剩餘時間 */
  remainingMs: number
}
export type ScoreEntry = EntryBase & { type: 'score'; side: Side; kind: ScoreKind; undone: boolean }
export type LogEntry =
  | ScoreEntry
  | (EntryBase & { type: 'undo'; targetId: number })
  | (EntryBase & { type: 'timer'; op: TimerOp })
  | (EntryBase & { type: 'duration'; durationMs: number })
  | (EntryBase & { type: 'rename'; side: Side; name: string })

export interface Match {
  names: Record<Side, string>
  timer: Timer
  log: LogEntry[]
  /** 賽程中的場次代號；臨時計分沒有 */
  boutId?: string
}

export const DEFAULT_DURATION_MS = 5 * 60_000
export const MIN_DURATION_MS = 1_000
export const MAX_DURATION_MS = 99 * 60_000 + 59_000
export const MAX_NAME_LENGTH = 30

/** mono：單調時鐘毫秒；wall：系統時間毫秒 */
export interface Now {
  mono: number
  wall: number
}

export type MatchAction =
  | { type: 'score'; side: Side; kind: ScoreKind }
  | { type: 'undo' }
  | { type: 'rename'; side: Side; name: string }
  | { type: 'setDuration'; durationMs: number }
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'resetTimer' }
  | { type: 'expire' }

export function createMatch(durationMs = DEFAULT_DURATION_MS): Match {
  return { names: { blue: '', white: '' }, timer: createTimer(durationMs), log: [] }
}

export function displayName(match: Pick<Match, 'names'>, side: Side): string {
  return match.names[side] || SIDE_LABEL[side]
}

export interface Totals {
  points: number
  advantages: number
  penalties: number
  disqualified: boolean
}

export function totals(log: readonly LogEntry[], side: Side): Totals {
  const result: Totals = { points: 0, advantages: 0, penalties: 0, disqualified: false }
  for (const entry of log) {
    if (entry.type !== 'score' || entry.undone || entry.side !== side) continue
    if (entry.kind === 'advantage') result.advantages += 1
    else if (entry.kind === 'penalty') result.penalties += 1
    else if (entry.kind === 'disqualification') result.disqualified = true
    else result.points += SCORE_RULES[entry.kind].points
  }
  return result
}

export function lastUndoable(log: readonly LogEntry[]): ScoreEntry | undefined {
  return log.findLast((e): e is ScoreEntry => e.type === 'score' && !e.undone)
}

type EntryBody = LogEntry extends infer E ? (E extends LogEntry ? Omit<E, keyof EntryBase> : never) : never

function append(match: Match, now: Now, body: EntryBody): Match {
  const base: EntryBase = {
    id: (match.log.at(-1)?.id ?? 0) + 1,
    at: new Date(now.wall).toISOString(),
    remainingMs: Math.round(remainingAt(match.timer, now.mono)),
  }
  return { ...match, log: [...match.log, { ...base, ...body } as LogEntry] }
}

/** 套用一個已確認的操作。不適用於目前狀態的操作會原樣傳回同一個物件。 */
export function reduceMatch(match: Match, action: MatchAction, now: Now): Match {
  const { timer } = match
  switch (action.type) {
    case 'score':
      if (action.kind === 'disqualification') {
        if (totals(match.log, action.side).disqualified) return match
        // 取消資格即停止比賽，先停錶再記錄
        match = reduceMatch(match, { type: 'pause' }, now)
      }
      return append(match, now, { type: 'score', side: action.side, kind: action.kind, undone: false })

    case 'undo': {
      const target = lastUndoable(match.log)
      if (!target) return match
      const log = match.log.map((e) => (e === target ? { ...target, undone: true } : e))
      return append({ ...match, log }, now, { type: 'undo', targetId: target.id })
    }

    case 'rename': {
      const name = action.name.trim().slice(0, MAX_NAME_LENGTH)
      if (name === match.names[action.side]) return match
      const next = { ...match, names: { ...match.names, [action.side]: name } }
      return append(next, now, { type: 'rename', side: action.side, name })
    }

    case 'setDuration': {
      const { durationMs } = action
      const valid =
        Number.isInteger(durationMs) && durationMs >= MIN_DURATION_MS && durationMs <= MAX_DURATION_MS
      if (timer.status !== 'idle' || !valid || durationMs === timer.durationMs) return match
      return append({ ...match, timer: createTimer(durationMs) }, now, { type: 'duration', durationMs })
    }

    case 'start': {
      if (timer.status !== 'idle' && timer.status !== 'paused') return match
      const op = timer.status === 'idle' ? 'start' : 'resume'
      return append({ ...match, timer: { ...timer, status: 'running', anchor: now.mono } }, now, {
        type: 'timer',
        op,
      })
    }

    case 'pause': {
      if (timer.status !== 'running') return match
      const elapsedMs = elapsedAt(timer, now.mono)
      if (elapsedMs >= timer.durationMs) return reduceMatch(match, { type: 'expire' }, now)
      return append({ ...match, timer: { ...timer, status: 'paused', elapsedMs, anchor: null } }, now, {
        type: 'timer',
        op: 'pause',
      })
    }

    case 'resetTimer':
      if (timer.status === 'idle') return match
      return append({ ...match, timer: createTimer(timer.durationMs) }, now, { type: 'timer', op: 'reset' })

    case 'expire':
      if (timer.status !== 'running' || remainingAt(timer, now.mono) > 0) return match
      return append(
        { ...match, timer: { ...timer, status: 'ended', elapsedMs: timer.durationMs, anchor: null } },
        now,
        { type: 'timer', op: 'end' },
      )
  }
}

/** 頁面中斷太久時使用：停在最後保存的時間，並留下紀錄。 */
export function interruptMatch(match: Match, now: Now): Match {
  if (match.timer.status !== 'running') return match
  return append({ ...match, timer: { ...match.timer, status: 'paused', anchor: null } }, now, {
    type: 'timer',
    op: 'interrupted',
  })
}
