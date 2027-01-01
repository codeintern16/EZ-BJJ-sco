import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  displayName,
  lastUndoable,
  MAX_DURATION_MS,
  MAX_NAME_LENGTH,
  MIN_DURATION_MS,
  POINT_KINDS,
  SCORE_RULES,
  scoreLabel,
  SIDE_LABEL,
  totals,
  type ScoreKind,
  type Side,
} from '../domain/match'
import { formatClock, type Timer } from '../domain/timer'
import { currentAsExportable, downloadJson } from '../store/export'
import { METHODS, OUTCOMES, type Method, type Outcome } from '../store/storage'
import { useApp, useRemaining } from './hooks'
import { LogList } from './LogList'
import { unlockSound } from './sound'

type Pending = { type: 'score'; side: Side; kind: ScoreKind } | { type: 'reset' } | { type: 'discard' }

/** 確認列剛出現時忽略點擊，避免連點計分按鈕時誤觸確認 */
const CONFIRM_GUARD_MS = 250

function ConfirmBar(props: { text: string; action: string; onConfirm: () => void; onCancel: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  const shownAt = useRef(0)
  useEffect(() => {
    shownAt.current = performance.now()
    button.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div
      role="group"
      aria-label="待確認操作"
      onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}
      className="fixed inset-x-0 bottom-0 z-20 border-t-4 border-gold bg-panel px-4 pt-3 short:pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
        <p role="status" className="min-w-0 flex-1 basis-60 text-xl font-black wrap-anywhere">
          {props.text}
        </p>
        <button className="btn min-h-14 px-6" onClick={props.onCancel}>
          取消
        </button>
        <button
          ref={button}
          className="btn btn-gold min-h-14 flex-1 text-lg sm:flex-none sm:px-10"
          onClick={() => {
            if (performance.now() - shownAt.current >= CONFIRM_GUARD_MS) props.onConfirm()
          }}
        >
          {props.action}
        </button>
      </div>
    </div>
  )
}

const isDuration = (ms: number) => ms >= MIN_DURATION_MS && ms <= MAX_DURATION_MS

function DurationForm({ durationMs, onApply }: { durationMs: number; onApply: (ms: number) => void }) {
  const split = (ms: number) => ({
    minutes: String(Math.floor(ms / 60_000)),
    seconds: String(Math.round(ms / 1000) % 60).padStart(2, '0'),
  })
  const [draft, setDraft] = useState(() => split(durationMs))
  const typed = (Number(draft.minutes) * 60 + Number(draft.seconds)) * 1000
  const valid =
    /^\d{1,2}$/.test(draft.minutes) &&
    /^\d{1,2}$/.test(draft.seconds) &&
    Number(draft.seconds) < 60 &&
    isDuration(typed)
  const apply = (ms: number) => {
    setDraft(split(ms))
    onApply(ms)
  }
  const step = (minutes: number) => {
    const next = (valid ? typed : durationMs) + minutes * 60_000
    return (
      <button
        type="button"
        className="btn digits min-w-14 text-2xl"
        aria-label={minutes > 0 ? '增加 1 分鐘' : '減少 1 分鐘'}
        disabled={!isDuration(next)}
        onClick={() => apply(next)}
      >
        {minutes > 0 ? '+1' : '−1'}
      </button>
    )
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (valid) apply(typed)
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center justify-center gap-2">
      <span className="mr-1 max-sm:w-full max-sm:text-center">比賽時間</span>
      {step(-1)}
      <input
        className="field w-13 px-1 text-center"
        inputMode="numeric"
        aria-label="分鐘"
        value={draft.minutes}
        onChange={(e) => setDraft({ ...draft, minutes: e.target.value })}
      />
      分
      <input
        className="field w-13 px-1 text-center"
        inputMode="numeric"
        aria-label="秒"
        value={draft.seconds}
        onChange={(e) => setDraft({ ...draft, seconds: e.target.value })}
      />
      秒
      {step(1)}
      <button className="btn" disabled={!valid || typed === durationMs}>
        套用
      </button>
      {!valid && (
        <p role="alert" className="w-full text-center text-gold">
          請輸入 0:01 到 99:59 之間的時間
        </p>
      )}
    </form>
  )
}

function ClockFace({ timer }: { timer: Timer }) {
  const remaining = useRemaining(timer)
  return (
    <p role="timer" className="digits text-6xl sm:text-8xl short:text-5xl">
      {formatClock(remaining)}
    </p>
  )
}

function NameInput({ side, name, onCommit }: { side: Side; name: string; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState(name)
  return (
    <input
      className="min-h-11 w-full min-w-0 rounded-md border border-current/60 bg-transparent px-3 text-lg font-bold placeholder:text-current/75"
      aria-label={`${SIDE_LABEL[side]}選手姓名`}
      placeholder={`${SIDE_LABEL[side]}姓名`}
      maxLength={MAX_NAME_LENGTH}
      autoComplete="off"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setDraft(draft.trim())
        onCommit(draft)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
      }}
    />
  )
}

function SidePanel({ side, onScore }: { side: Side; onScore: (side: Side, kind: ScoreKind) => void }) {
  const { store, state } = useApp()
  const { match } = state
  const t = totals(match.log, side)
  const blue = side === 'blue'
  const button = `flex min-h-14 cursor-pointer items-center justify-between gap-1 rounded-md px-3 font-bold ${
    blue ? 'bg-white/15 hover:bg-white/25' : 'bg-black/8 hover:bg-black/15'
  }`
  return (
    <section
      aria-label={SIDE_LABEL[side]}
      className={`min-w-0 p-3 sm:p-5 ${blue ? 'bg-gi-blue text-white' : 'bg-gi-white text-ink'}`}
    >
      {match.boutId ? (
        <h2 className="min-h-11 content-center text-lg font-bold wrap-anywhere">{match.names[side]}</h2>
      ) : (
        <NameInput
          key={match.names[side]}
          side={side}
          name={match.names[side]}
          onCommit={(name) => store.dispatch({ type: 'rename', side, name })}
        />
      )}
      <div className="my-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <p className="digits text-8xl sm:text-9xl" aria-label={`${SIDE_LABEL[side]} ${t.points} 分`}>
          {t.points}
        </p>
        <dl className="grid gap-1 text-sm font-bold sm:text-base">
          <div className="flex items-center justify-between gap-3 rounded-sm bg-gold px-2 py-1 text-ink">
            <dt>優勢</dt>
            <dd className="digits text-2xl">{t.advantages}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-sm bg-foul px-2 py-1 text-white">
            <dt>犯規</dt>
            <dd className="digits text-2xl">{t.penalties}</dd>
          </div>
        </dl>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {POINT_KINDS.map((kind) => (
          <button key={kind} className={button} onClick={() => onScore(side, kind)}>
            <span>{SCORE_RULES[kind].label}</span>
            <span className="digits text-2xl">+{SCORE_RULES[kind].points}</span>
          </button>
        ))}
        <button className={button} onClick={() => onScore(side, 'advantage')}>
          <span>優勢</span>
          <span className="digits text-2xl">+1</span>
        </button>
        <button className={button} onClick={() => onScore(side, 'penalty')}>
          犯規
        </button>
        <button
          className="min-h-14 cursor-pointer rounded-md border border-white/40 bg-foul px-3 font-bold text-white hover:brightness-125 disabled:cursor-not-allowed md:col-span-2"
          disabled={t.disqualified}
          onClick={() => onScore(side, 'disqualification')}
        >
          {t.disqualified ? '已取消資格' : 'DQ 取消資格'}
        </button>
      </div>
    </section>
  )
}

function FinishForm({ onDiscard }: { onDiscard: () => void }) {
  const { store, state } = useApp()
  const [pickedOutcome, setOutcome] = useState<Outcome | null>(null)
  const [pickedMethod, setMethod] = useState<Method | ''>('')
  // 裁判已記錄 DQ 時預先帶入結果，仍可更改
  const { log, boutId } = state.match
  // 賽程必須有勝方才能晉級
  const outcomes = (Object.keys(OUTCOMES) as Outcome[]).filter((o) => !boutId || o === 'blue' || o === 'white')
  const blueOut = totals(log, 'blue').disqualified
  const whiteOut = totals(log, 'white').disqualified
  const suggested: Outcome | null = blueOut && whiteOut ? (boutId ? null : 'none') : blueOut ? 'white' : whiteOut ? 'blue' : null
  const outcome = pickedOutcome ?? suggested
  const method = pickedMethod || (suggested !== null && outcome === suggested ? 'disqualification' : '')
  const decided = outcome === 'blue' || outcome === 'white'
  const ready = outcome !== null && (!decided || method !== '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!ready || outcome === null) return
    if (store.finish(outcome, decided && method ? method : null)) {
      setOutcome(null)
      setMethod('')
      window.scrollTo({ top: 0 })
    }
  }
  return (
    <form onSubmit={submit}>
      <h2 className="text-xl font-black">結束比賽</h2>
      <p className="mt-1 text-soft">
        {boutId ? '勝方由裁判選擇。儲存後會停止計時，勝者自動晉級。' : '結果由裁判選擇。儲存後會停止計時並開始新的一場。'}
      </p>
      <fieldset className="mt-4">
        <legend className="mb-2 font-bold">結果</legend>
        <div className="flex flex-wrap gap-2">
          {outcomes.map((o) => (
            <label
              key={o}
              className="btn has-checked:border-white has-checked:bg-white has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-gold"
            >
              <input
                type="radio"
                name="outcome"
                className="sr-only"
                checked={outcome === o}
                onChange={() => setOutcome(o)}
              />
              {OUTCOMES[o]}
            </label>
          ))}
        </div>
      </fieldset>
      {decided && (
        <label className="mt-4 block">
          <span className="mb-2 block font-bold">獲勝方式</span>
          <select className="field w-full max-w-xs" value={method} onChange={(e) => setMethod(e.target.value as Method | '')}>
            <option value="">請選擇</option>
            {(Object.keys(METHODS) as Method[]).map((m) => (
              <option key={m} value={m}>
                {METHODS[m]}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <button className="btn btn-gold" disabled={!ready}>
          {boutId ? '儲存結果' : '儲存並開始新比賽'}
        </button>
        <button type="button" className="btn" onClick={onDiscard}>
          {boutId ? '放棄這場' : '不儲存，直接重來'}
        </button>
      </div>
    </form>
  )
}

export function Referee() {
  const { store, state } = useApp()
  const { match } = state
  const { timer } = match
  const [pending, setPending] = useState<Pending | null>(null)
  const trigger = useRef<Element | null>(null)
  const undoable = lastUndoable(match.log)

  const ask = (next: Pending) => {
    if (!pending) trigger.current = document.activeElement
    setPending(next)
  }
  const close = () => {
    setPending(null)
    if (trigger.current instanceof HTMLElement) trigger.current.focus({ preventScroll: true })
  }
  const confirm = () => {
    if (pending?.type === 'score') store.dispatch(pending)
    else if (pending?.type === 'reset') store.dispatch({ type: 'resetTimer' })
    else if (pending?.type === 'discard') store.discard()
    close()
  }

  const describePending = (p: Pending) => {
    if (p.type === 'reset') return { text: '計時器回到起點？得分會保留。', action: '重設計時器' }
    if (p.type === 'discard' && match.boutId) {
      return { text: '放棄這場的得分與歷史？這一場會回到未開始。', action: '放棄這場' }
    }
    if (p.type === 'discard') return { text: '清除這場比賽的姓名、得分與歷史？無法復原。', action: '清除並重來' }
    const text = `${displayName(match, p.side)}：${scoreLabel(p.kind)}`
    return p.kind === 'disqualification'
      ? { text: `${text}，並停止計時`, action: '確認取消資格' }
      : { text, action: '確認紀錄' }
  }
  const bar = pending && describePending(pending)

  return (
    <main className={pending ? 'pb-40' : 'pb-8'}>
      <h1 className="sr-only">裁判操作</h1>
      <section
        aria-label="計時器"
        className={`sticky top-0 z-10 border-b border-line px-3 py-3 short:py-1 ${timer.status === 'ended' ? 'bg-foul' : 'bg-mat'}`}
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-4 gap-y-3 sm:gap-x-8">
          <ClockFace timer={timer} />
          {timer.status === 'ended' && (
            <p role="alert" className="text-2xl font-black sm:text-3xl">
              時間到
            </p>
          )}
          <div className="flex gap-2">
            {timer.status === 'running' ? (
              <button className="btn min-h-14 min-w-20 border-white sm:min-w-28 short:min-h-11 bg-white text-lg text-ink" onClick={() => store.dispatch({ type: 'pause' })}>
                暫停
              </button>
            ) : (
              timer.status !== 'ended' && (
                <button
                  className="btn min-h-14 min-w-20 border-white sm:min-w-28 short:min-h-11 bg-white text-lg text-ink"
                  onClick={() => {
                    unlockSound()
                    store.dispatch({ type: 'start' })
                  }}
                >
                  {timer.status === 'idle' ? '開始' : '繼續'}
                </button>
              )
            )}
            <button className="btn min-h-14 short:min-h-11" disabled={timer.status === 'idle'} onClick={() => ask({ type: 'reset' })}>
              重設
            </button>
          </div>
        </div>
      </section>

      {timer.status === 'idle' && (
        <div className="px-4 py-3">
          <DurationForm
            durationMs={timer.durationMs}
            onApply={(durationMs) => store.dispatch({ type: 'setDuration', durationMs })}
          />
        </div>
      )}

      <div className="mx-auto grid max-w-7xl grid-cols-2">
        <SidePanel side="blue" onScore={(side, kind) => ask({ type: 'score', side, kind })} />
        <SidePanel side="white" onScore={(side, kind) => ask({ type: 'score', side, kind })} />
      </div>

      <div className="mx-auto max-w-5xl px-4 py-4">
        <button className="btn min-h-14 w-full" disabled={!undoable} onClick={() => store.dispatch({ type: 'undo' })}>
          {undoable ? `撤銷上一筆：${SIDE_LABEL[undoable.side]} ${scoreLabel(undoable.kind)}` : '沒有可撤銷的操作'}
        </button>
        <div className="mt-8 grid gap-10 md:grid-cols-2">
          <section aria-label="操作歷史">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-xl font-black">操作歷史</h2>
              <button
                className="btn"
                onClick={() => {
                  const { match: m } = store.getState()
                  downloadJson([currentAsExportable(m, performance.now())], m.names)
                }}
              >
                匯出本場 JSON
              </button>
            </div>
            <LogList log={match.log} />
          </section>
          <FinishForm onDiscard={() => ask({ type: 'discard' })} />
        </div>
      </div>

      {bar && <ConfirmBar key={JSON.stringify(pending)} {...bar} onConfirm={confirm} onCancel={close} />}
    </main>
  )
}
