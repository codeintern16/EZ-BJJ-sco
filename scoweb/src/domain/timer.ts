export const TIMER_STATUSES = ['idle', 'running', 'paused', 'ended'] as const
export type TimerStatus = (typeof TIMER_STATUSES)[number]

export interface Timer {
  status: TimerStatus
  durationMs: number
  /** 截至 anchor（或停止時）已累計的時間 */
  elapsedMs: number
  /** 開始計時當下的 performance.now()；未執行時為 null */
  anchor: number | null
}

export function createTimer(durationMs: number): Timer {
  return { status: 'idle', durationMs, elapsedMs: 0, anchor: null }
}

export function elapsedAt(timer: Timer, mono: number): number {
  const running = timer.anchor === null ? 0 : Math.max(0, mono - timer.anchor)
  return Math.min(timer.durationMs, timer.elapsedMs + running)
}

export function remainingAt(timer: Timer, mono: number): number {
  return timer.durationMs - elapsedAt(timer, mono)
}

/** 無條件進位到秒，因此只有真正結束時才會顯示 0:00。 */
export function formatClock(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
