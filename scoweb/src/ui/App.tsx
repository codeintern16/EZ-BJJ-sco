import { useEffect, useRef } from 'react'
import { Display } from './Display'
import { useApp, useRoute, type Route } from './hooks'
import { Records } from './Records'
import { Referee } from './Referee'
import { playBuzzer } from './sound'

function Header({ route }: { route: Route }) {
  const link = 'flex min-h-11 items-center px-2 font-bold text-soft hover:text-white aria-[current=page]:text-white aria-[current=page]:underline underline-offset-8 decoration-2'
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 border-b border-line px-3">
      <nav aria-label="主選單" className="flex">
        <a className={link} href="#/" aria-current={route === 'referee' ? 'page' : undefined}>
          裁判
        </a>
        <a className={link} href="#/records" aria-current={route === 'records' ? 'page' : undefined}>
          紀錄
        </a>
        <a className={link} href="#/display">
          觀眾畫面
        </a>
      </nav>
      <a className={`${link} max-sm:hidden`} href="#/display" target="_blank" rel="noreferrer">
        在新視窗開啟觀眾畫面
      </a>
    </header>
  )
}

export function App() {
  const { store, control, state } = useApp()
  const route = useRoute()
  const { status } = state.match.timer

  useEffect(() => {
    if (route !== 'display') control.request()
  }, [route, control])

  useEffect(() => {
    const id = setInterval(() => store.tick(), 100)
    const flush = () => store.flush()
    const sync = (e: StorageEvent) => store.sync(e.key)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('storage', sync)
    return () => {
      clearInterval(id)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('storage', sync)
    }
  }, [store])

  const previous = useRef(status)
  useEffect(() => {
    if (previous.current === 'running' && status === 'ended') playBuzzer()
    previous.current = status
  }, [status])

  if (route === 'display') return <Display />
  if (state.role === 'viewer') return null // 等待取得操作權，通常不到一瞬間
  if (state.role === 'waiting') {
    return (
      <main className="mx-auto max-w-lg px-6 py-20">
        <h1 className="text-2xl font-black">另一個分頁正在操作計分板</h1>
        <p className="mt-3 text-soft">為避免互相覆寫，同時只能有一個分頁操作。接手後，原分頁會停止操作，計時不受影響。</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="btn btn-gold" onClick={() => control.takeover()}>
            由這個分頁接手
          </button>
          <a className="btn" href="#/display">
            只看觀眾畫面
          </a>
        </div>
      </main>
    )
  }
  return (
    <>
      <Header route={route} />
      {state.saveError && (
        <p role="alert" className="bg-foul px-4 py-3 font-bold">
          無法保存到瀏覽器，重新整理會遺失資料。請匯出 JSON 備份，並檢查瀏覽器的儲存空間或隱私設定。
        </p>
      )}
      {state.notice && (
        <div role="status" className="flex items-center justify-between gap-4 bg-panel px-4 py-2">
          <p className="min-w-0 wrap-anywhere">{state.notice}</p>
          <button className="btn shrink-0" onClick={() => store.dismissNotice()}>
            知道了
          </button>
        </div>
      )}
      {route === 'records' ? <Records /> : <Referee />}
    </>
  )
}
