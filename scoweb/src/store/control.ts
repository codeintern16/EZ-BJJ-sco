import type { Role } from './store'

interface Controllable {
  acquire(takeover: boolean): void
  wait(): void
  getState(): { role: Role }
}

/** 用 Web Locks 確保同一時間只有一個分頁能操作。 */
export function createControl(store: Controllable, lockName: string) {
  let requested = false

  const request = (steal: boolean) => {
    navigator.locks
      .request(lockName, { steal }, () => {
        store.acquire(steal)
        return new Promise<never>(() => {}) // 持有到分頁關閉或被接手
      })
      .catch(() => {
        store.wait()
        request(false) // 重新排隊，對方關閉後自動取回
      })
  }

  return {
    request() {
      if (requested) return
      requested = true
      // 非安全環境（例如以 http 區網位址開啟）沒有 Web Locks
      if (!('locks' in navigator)) {
        store.acquire(false)
        return
      }
      request(false)
      setTimeout(() => {
        if (store.getState().role === 'viewer') store.wait()
      }, 500)
    },
    takeover() {
      request(true)
    },
  }
}
export type Control = ReturnType<typeof createControl>
