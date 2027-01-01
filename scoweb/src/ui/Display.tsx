import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { displayName, totals, type Match, type Side } from '../domain/match'
import { formatClock } from '../domain/timer'
import { OUTCOMES } from '../store/storage'
import { useApp, useRemaining } from './hooks'

const subscribeFullscreen = (cb: () => void) => {
  document.addEventListener('fullscreenchange', cb)
  return () => document.removeEventListener('fullscreenchange', cb)
}

function Row({ match, side }: { match: Match; side: Side }) {
  const { points, advantages, penalties, disqualified } = totals(match.log, side)
  const colors = side === 'blue' ? 'bg-gi-blue text-white' : 'bg-gi-white text-ink'
  return (
    <section
      aria-label={displayName(match, side)}
      className={`${colors} grid min-h-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-[3vw] px-[4vw] portrait:grid-cols-[minmax(0,1fr)_auto] portrait:content-center`}
    >
      <h2 className="line-clamp-2 text-[min(11svh,6vw)] leading-tight font-black wrap-anywhere portrait:col-span-2 portrait:text-[min(6svh,10vw)]">
        {displayName(match, side)}
      </h2>
      <dl className="grid gap-[1.5svh] text-[min(5svh,3vw)] font-bold portrait:text-[min(3svh,5vw)]">
        <div className="flex items-center justify-between gap-[1.5vw] rounded-md bg-gold px-[1.2vw] py-[1svh] text-ink">
          <dt>優勢</dt>
          <dd className="digits text-[min(11svh,7vw)] portrait:text-[min(6svh,12vw)]">{advantages}</dd>
        </div>
        <div className="flex items-center justify-between gap-[1.5vw] rounded-md bg-foul px-[1.2vw] py-[1svh] text-white">
          <dt>犯規</dt>
          <dd className="digits text-[min(11svh,7vw)] portrait:text-[min(6svh,12vw)]">{penalties}</dd>
        </div>
      </dl>
      <p
        aria-label={disqualified ? '取消資格' : `${points} 分`}
        className="digits min-w-[2ch] text-right text-[min(37svh,22vw)] portrait:text-[min(24svh,42vw)]"
      >
        {disqualified ? 'DQ' : points}
      </p>
    </section>
  )
}

function Clock({ match, result }: { match: Match; result: string | null }) {
  const remaining = useRemaining(match.timer)
  const over = remaining <= 0 && !result
  const { status } = match.timer
  return (
    <div
      className={`flex flex-wrap items-center justify-center gap-x-[4vw] px-[4vw] py-[2.5svh] ${over ? 'bg-foul' : 'bg-mat'}`}
    >
      <p role="timer" className="digits text-[min(25svh,24vw)] portrait:text-[min(20svh,36vw)]">
        {formatClock(remaining)}
      </p>
      <p role="status" className="text-[min(9svh,8vw)] font-black">
        {result ?? (over ? '時間到' : status === 'paused' ? '暫停' : '')}
      </p>
    </div>
  )
}

export function Display({ back }: { back: ReactNode }) {
  const { state } = useApp()
  const { match } = state
  const result = match.boutId === undefined ? undefined : state.records[0]
  const fullscreen = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement !== null)
  const [touched, setTouched] = useState(0)
  const [failed, setFailed] = useState(false)

  // 全螢幕時點一下或移動滑鼠才短暫顯示按鈕
  useEffect(() => {
    if (!touched) return
    const id = setTimeout(() => setTouched(0), 3000)
    return () => clearTimeout(id)
  }, [touched])

  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFailed(false)
      setTouched(0)
    } catch {
      setFailed(true)
    }
  }

  return (
    <main
      className="relative grid h-svh grid-rows-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] overflow-hidden"
      onPointerMove={(e) => fullscreen && setTouched(e.timeStamp)}
      onPointerDown={(e) => fullscreen && setTouched(e.timeStamp)}
    >
      <h1 className="sr-only">比賽計分</h1>
      <Row match={match} side="blue" />
      <Row match={match} side="white" />
      <Clock match={match} result={result ? OUTCOMES[result.outcome] : null} />
      {(!fullscreen || touched > 0) && (
        <div
          className={`flex items-center justify-end gap-2 bg-mat p-2 text-sm short:absolute short:right-0 short:bottom-0 ${fullscreen ? 'absolute right-0 bottom-0' : ''}`}
        >
          {failed && <span className="px-3 py-2">無法進入全螢幕，請改用瀏覽器選單</span>}
          {back}
          {document.fullscreenEnabled && (
            <button className="btn" onClick={() => void toggle()}>
              {fullscreen ? '離開全螢幕' : '全螢幕'}
            </button>
          )}
        </div>
      )}
    </main>
  )
}
