import { scoreLabel, SIDE_LABEL, type LogEntry, type TimerOp } from '../domain/match'
import { formatClock } from '../domain/timer'

const TIMER_TEXT: Record<TimerOp, string> = {
  start: '開始計時',
  pause: '暫停',
  resume: '繼續計時',
  reset: '重設計時器',
  end: '時間到',
  interrupted: '頁面中斷，自動暫停',
}

function describe(entry: LogEntry, log: readonly LogEntry[]): string {
  switch (entry.type) {
    case 'score':
      return `${SIDE_LABEL[entry.side]} ${scoreLabel(entry.kind)}`
    case 'undo': {
      const target = log.find((e) => e.id === entry.targetId)
      return `撤銷「${target ? describe(target, log) : `第 ${entry.targetId} 筆`}」`
    }
    case 'timer':
      return TIMER_TEXT[entry.op]
    case 'duration':
      return `比賽時間設為 ${formatClock(entry.durationMs)}`
    case 'rename':
      return entry.name ? `${SIDE_LABEL[entry.side]}姓名改為「${entry.name}」` : `清除${SIDE_LABEL[entry.side]}姓名`
  }
}

export function LogList({ log }: { log: readonly LogEntry[] }) {
  if (log.length === 0) return <p className="text-soft">尚無操作。</p>
  return (
    <ol className="max-h-80 overflow-y-auto" tabIndex={0} aria-label="操作歷史，由新到舊">
      {log.toReversed().map((entry) => {
        const undone = entry.type === 'score' && entry.undone
        return (
          <li key={entry.id} className="flex items-baseline gap-4 border-b border-line py-2">
            <span className="digits w-12 shrink-0 text-right text-xl">{formatClock(entry.remainingMs)}</span>
            <span className="min-w-0 flex-1 wrap-anywhere">
              <span className={undone ? 'text-soft line-through' : ''}>{describe(entry, log)}</span>
              {undone && <span className="ml-2 text-soft">已撤銷</span>}
            </span>
            <time dateTime={entry.at} className="shrink-0 text-sm text-soft tabular-nums">
              {new Date(entry.at).toLocaleTimeString('zh-TW', { hour12: false })}
            </time>
          </li>
        )
      })}
    </ol>
  )
}
