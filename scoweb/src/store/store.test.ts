import { beforeEach, describe, expect, it } from 'vitest'
import { totals } from '../domain/match'
import { remainingAt } from '../domain/timer'
import { QUICK_KEYS } from './storage'

import { createStore } from './store'

const CURRENT_KEY = QUICK_KEYS.current
const RECORDS_KEY = QUICK_KEYS.records

let data: Map<string, string>
let wall: number
let failing: boolean

/** 每次呼叫模擬開啟一個新頁面：單調時鐘歸零，系統時間延續 */
function openPage() {
  const origin = wall
  return createStore({
    storage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => {
        if (failing) throw new DOMException('full', 'QuotaExceededError')
        data.set(k, v)
      },
      removeItem: (k) => void data.delete(k),
    },
    now: () => ({ mono: wall - origin, wall }),
  })
}
const remaining = (s: ReturnType<typeof openPage>, mono: number) => remainingAt(s.getState().match.timer, mono)

beforeEach(() => {
  data = new Map()
  wall = 1_800_000_000_000
  failing = false
})

describe('保存與復原', () => {
  it('重新整理後保留分數、姓名、歷史，計時繼續', () => {
    const a = openPage()
    a.acquire(false)
    a.dispatch({ type: 'rename', side: 'blue', name: '甲' })
    a.dispatch({ type: 'start' })
    a.dispatch({ type: 'score', side: 'blue', kind: 'guardPass' })
    wall += 20_000
    a.flush()
    wall += 2_000
    const b = openPage()
    b.acquire(false)
    const { match } = b.getState()
    expect(match.names.blue).toBe('甲')
    expect(totals(match.log, 'blue').points).toBe(3)
    expect(match.log).toHaveLength(3)
    expect(match.timer.status).toBe('running')
    expect(remaining(b, 0)).toBe(278_000)
  })

  it('中斷過久則停在最後保存時間', () => {
    const a = openPage()
    a.acquire(false)
    a.dispatch({ type: 'start' })
    wall += 5_000
    a.tick()
    wall += 60_000
    const b = openPage()
    b.acquire(false)
    expect(b.getState().match.timer.status).toBe('paused')
    expect(remaining(b, 0)).toBe(295_000)
    expect(b.getState().match.log.at(-1)).toMatchObject({ op: 'interrupted', remainingMs: 295_000 })
    expect(b.getState().notice).toContain('中斷')
  })

  it('損毀資料會備份而非直接覆寫', () => {
    data.set(CURRENT_KEY, '{壞掉')
    data.set(RECORDS_KEY, '[{"id":1}]')
    const a = openPage()
    a.acquire(false)
    expect([...data.values()]).toEqual(expect.arrayContaining(['{壞掉', '[{"id":1}]']))
    expect(a.getState().notice).toContain('備份')
  })

  it('保存失敗時告知，恢復後清除', () => {
    const a = openPage()
    a.acquire(false)
    failing = true
    a.dispatch({ type: 'score', side: 'blue', kind: 'mount' })
    expect(a.getState().saveError).toBe(true)
    expect(totals(a.getState().match.log, 'blue').points).toBe(4)
    failing = false
    a.flush()
    expect(a.getState().saveError).toBe(false)
  })
})

describe('分頁同步', () => {
  it('只讀分頁不能操作，但會跟上變更', () => {
    const referee = openPage()
    const viewer = openPage()
    referee.acquire(false)
    viewer.dispatch({ type: 'start' })
    expect(viewer.getState().match.timer.status).toBe('idle')
    referee.dispatch({ type: 'start' })
    wall += 3_000
    viewer.sync(CURRENT_KEY)
    expect(remaining(viewer, 3_000)).toBe(297_000)
  })
})

describe('比賽紀錄', () => {
  it('儲存時停錶、開新比賽並沿用時間；可刪除', () => {
    const a = openPage()
    a.acquire(false)
    a.dispatch({ type: 'setDuration', durationMs: 60_000 })
    a.dispatch({ type: 'start' })
    wall += 10_000
    expect(a.finish('blue', 'submission')).toBe(true)
    const { match, records } = a.getState()
    expect(records[0]).toMatchObject({ elapsedMs: 10_000, outcome: 'blue', method: 'submission' })
    expect(records[0]!.log.at(-1)).toMatchObject({ op: 'pause' })
    expect(match.log).toEqual([])
    expect(match.timer).toMatchObject({ status: 'idle', durationMs: 60_000 })
    const b = openPage()
    expect(b.getState().records).toEqual(records)
    a.deleteRecord(records[0]!.id)
    expect(openPage().getState().records).toEqual([])
  })

  it('寫入失敗時保留目前比賽', () => {
    const a = openPage()
    a.acquire(false)
    a.dispatch({ type: 'score', side: 'white', kind: 'sweep' })
    failing = true
    expect(a.finish('white', 'points')).toBe(false)
    expect(totals(a.getState().match.log, 'white').points).toBe(2)
    expect(a.getState().records).toEqual([])
  })

  it('時間到自動結束計時', () => {
    const a = openPage()
    a.acquire(false)
    a.dispatch({ type: 'start' })
    wall += 300_000
    a.tick()
    expect(a.getState().match.timer.status).toBe('ended')
  })
})
