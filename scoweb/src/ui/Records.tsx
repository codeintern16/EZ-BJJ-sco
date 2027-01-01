import { useState } from 'react'
import { displayName, totals, type Side } from '../domain/match'
import { formatClock } from '../domain/timer'
import { downloadJson } from '../store/export'
import { METHODS, OUTCOMES, type MatchRecord } from '../store/storage'
import { useApp } from './hooks'
import { LogList } from './LogList'

function SideResult({ record, side }: { record: MatchRecord; side: Side }) {
  const t = totals(record.log, side)
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className={`h-8 w-2 shrink-0 rounded-sm ${side === 'blue' ? 'bg-gi-blue' : 'bg-gi-white'}`}
      />
      <span className="min-w-0 flex-1 font-bold wrap-anywhere">{displayName(record, side)}</span>
      <span className="text-sm text-soft">
        優勢 {t.advantages}　犯規 {t.penalties}
        {t.disqualified && <strong className="ml-3 text-white">DQ</strong>}
      </span>
      <span className="digits w-12 text-right text-4xl" aria-label={`${t.points} 分`}>
        {t.points}
      </span>
    </div>
  )
}

export function RecordSummary({ record }: { record: MatchRecord }) {
  return (
    <>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-bold">
          {OUTCOMES[record.outcome]}
          {record.method && `（${METHODS[record.method]}）`}
        </h2>
        <p className="text-sm text-soft">
          <time dateTime={record.finishedAt}>
            {new Date(record.finishedAt).toLocaleString('zh-TW', { hour12: false })}
          </time>
          <span className="ml-3">
            剩餘 {formatClock(record.durationMs - record.elapsedMs)} / {formatClock(record.durationMs)}
          </span>
        </p>
      </div>
      <div className="grid gap-2">
        <SideResult record={record} side="blue" />
        <SideResult record={record} side="white" />
      </div>
      <details className="mt-3">
        <summary className="min-h-11 cursor-pointer content-center">操作歷史（{record.log.length} 筆）</summary>
        <LogList log={record.log} />
      </details>
      <button className="btn mt-2" onClick={() => downloadJson([record], record.names)}>
        匯出 JSON
      </button>
    </>
  )
}

function RecordItem({ record }: { record: MatchRecord }) {
  const { store } = useApp()
  const [deleting, setDeleting] = useState(false)
  return (
    <li className="border-b border-line py-5">
      <RecordSummary record={record} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {deleting ? (
          <>
            <button className="btn border-foul bg-foul" onClick={() => store.deleteRecord(record.id)}>
              永久刪除這筆紀錄
            </button>
            <button className="btn" onClick={() => setDeleting(false)}>
              保留
            </button>
          </>
        ) : (
          <button className="btn" onClick={() => setDeleting(true)}>
            刪除
          </button>
        )}
      </div>
    </li>
  )
}

export function Records() {
  const { records } = useApp().state
  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black">臨時計分紀錄</h1>
        <button className="btn" disabled={records.length === 0} onClick={() => downloadJson(records, null)}>
          匯出全部 JSON
        </button>
      </div>
      {records.length === 0 ? (
        <p className="mt-8 text-soft">還沒有紀錄。在臨時計分結束並儲存比賽後，會出現在這裡。</p>
      ) : (
        <ul>
          {records.map((r) => (
            <RecordItem key={r.id} record={r} />
          ))}
        </ul>
      )}
    </main>
  )
}
