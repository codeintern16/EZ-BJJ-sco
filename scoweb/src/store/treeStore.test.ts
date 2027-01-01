import { beforeEach, expect, it } from 'vitest'
import { createBracket, movePlayer, returnAll } from '../domain/bracket'
import { totals } from '../domain/match'
import { boutKeys } from './storage'
import { createStore } from './store'
import { createTreeStore, readyNames } from './treeStore'

let data: Map<string, string>
let wall: number
let failing: boolean
const storage = {
  getItem: (k: string) => data.get(k) ?? null,
  setItem(k: string, v: string) {
    if (failing) throw new DOMException('full', 'QuotaExceededError')
    data.set(k, v)
  },
  removeItem: (k: string) => void data.delete(k),
}
const now = () => ({ mono: wall, wall })
const players = ['甲', '乙', '丙', '丁'].map((name, i) => ({ number: String(i + 1), name }))

const openTree = () => {
  const tree = createTreeStore({ storage, now })
  tree.acquire()
  return tree
}
/** 模擬另外開一個分頁操作某一場 */
const openBout = (boutId: string, bracketId = 'a') => {
  const tree = createTreeStore({ storage, now })
  const names = () => readyNames(tree.getState(), boutId) ?? { blue: '', white: '' }
  const s = createStore({ storage, now, keys: boutKeys(bracketId, boutId), bout: { id: boutId, names } })
  s.acquire(false)
  return s
}
const setup = () => {
  const tree = openTree()
  tree.replace(createBracket(players, 'a'))
  tree.edit((b) => ({ ...b, slots: ['1', '2', '3', '4'] }))
  return tree
}

beforeEach(() => {
  data = new Map()
  wall = 1_800_000_000_000
  failing = false
})

it('兩場同時進行並交錯存檔，互不覆寫，勝者都晉級', () => {
  const tree = setup()
  const first = openBout('0-0')
  const second = openBout('0-1')
  expect(second.getState().match.names).toEqual({ blue: '3 丙', white: '4 丁' })
  first.dispatch({ type: 'start' })
  wall += 5_000
  second.dispatch({ type: 'start' })
  first.dispatch({ type: 'score', side: 'blue', kind: 'mount' })
  second.dispatch({ type: 'score', side: 'white', kind: 'sweep' })
  tree.sync()
  const { bouts } = tree.getState()
  expect(totals(bouts.get('0-0')!.match!.log, 'blue').points).toBe(4)
  expect(totals(bouts.get('0-1')!.match!.log, 'white').points).toBe(2)
  expect(readyNames(tree.getState(), '1-0')).toBeNull()
  first.finish('blue', 'points')
  second.finish('white', 'points')
  tree.sync()
  expect(readyNames(tree.getState(), '1-0')).toEqual({ blue: '1 甲', white: '4 丁' })
  expect(first.getState().records[0]!.elapsedMs).toBe(5_000)
})

it('結束或放棄後，關閉分頁時的保存不會讓場次又變成進行中', () => {
  const tree = setup()
  const a = openBout('0-0')
  a.finish('blue', 'points')
  a.flush()
  const b = openBout('0-1')
  b.discard()
  b.flush()
  tree.sync()
  expect(tree.getState().bouts.get('0-0')).toMatchObject({ match: null })
  expect(tree.getState().bouts.has('0-1')).toBe(false)
  b.restart()
  tree.sync()
  expect(tree.getState().bouts.get('0-1')!.match).not.toBeNull()
})

it('開始後鎖定位置、不能換名單；即使比賽樹還沒收到通知', () => {
  const tree = setup()
  const bout = openBout('0-0')
  expect(tree.edit(returnAll)).toBe(false)
  expect(tree.getState().bracket!.slots).toEqual(['1', '2', '3', '4'])
  expect(tree.replace(createBracket(players, 'b'))).toBe(false)
  bout.discard()
  expect(tree.edit(returnAll)).toBe(true)
  expect(tree.replace(createBracket(players, 'b'))).toBe(true)
})

it('撤回結果會還原比分與時間', () => {
  const tree = setup()
  const a = openBout('0-0')
  a.dispatch({ type: 'start' })
  a.dispatch({ type: 'score', side: 'blue', kind: 'mount' })
  wall += 10_000
  a.finish('white', 'points')
  const reopened = openBout('0-0')
  expect(reopened.getState().match.timer.elapsedMs).toBe(10_000)
  expect(reopened.reopen()).toBe(true)
  const { match } = openBout('0-0').getState()
  expect(match).toMatchObject({ boutId: '0-0', timer: { status: 'paused', elapsedMs: 10_000 } })
  expect(totals(match.log, 'blue').points).toBe(4)
  tree.sync()
  expect(tree.getState().bouts.get('0-0')).toMatchObject({ record: null })
})

it('新場次沿用上次設定的比賽時間', () => {
  setup()
  openBout('0-0').dispatch({ type: 'setDuration', durationMs: 360_000 })
  expect(openBout('0-1').getState().match.timer.durationMs).toBe(360_000)
})

it('換新賽程後清除舊結果；寫入失敗則保留', () => {
  const tree = setup()
  openBout('0-0').finish('blue', 'points')
  failing = true
  expect(tree.replace(createBracket(players, 'b'))).toBe(false)
  expect(tree.getState().saveError).toBe(true)
  failing = false
  tree.sync()
  expect(tree.getState().bouts.size).toBe(1)
  expect(tree.replace(createBracket(players, 'b'))).toBe(true)
  expect(tree.getState().bouts.size).toBe(0)
  expect([...data.keys()].filter((k) => k.includes(':bout:'))).toEqual([])
})

it('解除鎖定後可換對手，鎖定前不能開新場次，進行中的場次不動', () => {
  const tree = setup()
  const running = openBout('0-0')
  const swap = () => tree.edit((b, res, started) => movePlayer(b, res, started, '4', '0-2'))
  expect(swap()).toBe(false)
  tree.setUnlocked(true)
  expect(swap()).toBe(true)
  expect(readyNames(tree.getState(), '0-1')).toBeNull()
  expect(tree.edit((b, res, started) => movePlayer(b, res, started, '1', '0-3'))).toBe(false)
  tree.edit((b, res, started) => movePlayer(b, res, started, '4', null))
  tree.setUnlocked(false) // 還有人沒排入
  expect(tree.getState().bracket!.unlocked).toBe(true)
  tree.edit((b, res, started) => movePlayer(b, res, started, '4', '0-2'))
  tree.setUnlocked(false)
  expect(readyNames(tree.getState(), '0-1')).toEqual({ blue: '4 丁', white: '3 丙' })
  expect(running.getState().match.names).toEqual({ blue: '1 甲', white: '2 乙' })
})

it('換過的晉級路線重新載入後仍在', () => {
  const tree = setup()
  openBout('0-0').finish('blue', 'points')
  tree.setUnlocked(true)
  expect(tree.edit((b, res, started) => movePlayer(b, res, started, '1', '1-1'))).toBe(true)
  tree.setUnlocked(false)
  const final = openTree().getState().rounds[1]![0]!
  expect(final.white).toMatchObject({ type: 'player', player: { number: '1' } })
  expect(final.blue).toMatchObject({ type: 'pending', from: '0-1' })
})
