import { useEffect, type ReactNode } from 'react'
import type { Control } from '../store/control'
import type { Role } from '../store/store'
import { useApp } from './hooks'

interface GuardProps {
  state: { role: Role; notice: string | null; saveError: boolean }
  control: Control
  onDismiss: () => void
  /** 正在操作的東西，例如「第 3 場」 */
  subject: string
  display?: ReactNode
  children: ReactNode
}

/** 取得操作權後才顯示內容，並顯示保存失敗與其他通知 */
export function Guard({ state, control, onDismiss, subject, display, children }: GuardProps) {
  useEffect(() => control.request(), [control])

  if (state.role === 'viewer') return null // 等待取得操作權，通常不到一瞬間
  if (state.role === 'waiting') {
    return (
      <main className="mx-auto max-w-lg px-6 py-20">
        <h1 className="text-2xl font-black">另一個分頁正在操作{subject}</h1>
        <p className="mt-3 text-soft">
          為避免互相覆寫，同時只能有一個分頁操作。接手後，原分頁會停止操作，計時不受影響。
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="btn btn-gold" onClick={() => control.takeover()}>
            由這個分頁接手
          </button>
          {display}
        </div>
      </main>
    )
  }
  return (
    <>
      {state.saveError && (
        <p role="alert" className="bg-foul px-4 py-3 font-bold">
          無法保存到瀏覽器，重新整理會遺失資料。請匯出 JSON 備份，並檢查瀏覽器的儲存空間或隱私設定。
        </p>
      )}
      {state.notice && (
        <div role="status" className="flex items-center justify-between gap-4 bg-panel px-4 py-2">
          <p className="min-w-0 wrap-anywhere">{state.notice}</p>
          <button className="btn shrink-0" onClick={onDismiss}>
            知道了
          </button>
        </div>
      )}
      {children}
    </>
  )
}

/** 計分板用的 Guard，資料取自目前的 AppContext */
export function Page(props: { subject: string; display: ReactNode; children: ReactNode }) {
  const { store, control, state } = useApp()
  return <Guard {...props} state={state} control={control} onDismiss={() => store.dismissNotice()} />
}
