import { describe, expect, it } from 'vitest'
import {
  buildRounds,
  createBracket,
  drawRemaining,
  movePlayer,
  returnAll,
  nextBoutId,
  placePlayer,
  seedCount,
  seedPairs,
  unplaced,
  type Bracket,
  type Player,
  type Winner,
} from './bracket'

const roster = (n: number): Player[] =>
  Array.from({ length: n }, (_, i) => ({ number: String(i + 1), name: `選手${i + 1}` }))

describe('賽程', () => {
  it.each(Array.from({ length: 31 }, (_, i) => i + 2))('%i 人：打完人數減 1 場，產生唯一冠軍', (n) => {
    const b = drawRemaining(createBracket(roster(n), 'x'))
    expect(unplaced(b)).toEqual([])
    const results = new Map<string, Winner>()
    const alive = new Set(b.players.map((p) => p.number))
    const fought = new Set<string>()
    for (;;) {
      const bout = buildRounds(b, results)
        .flat()
        .find((x) => !x.winner && x.blue.type === 'player' && x.white.type === 'player')
      if (!bout || bout.blue.type !== 'player' || bout.white.type !== 'player') break
      const winner: Winner = bout.order % 2 ? 'blue' : 'white'
      const loser = bout[winner === 'blue' ? 'white' : 'blue']
      if (loser.type === 'player') expect(alive.delete(loser.player.number)).toBe(true)
      fought.add(bout.blue.player.number).add(bout.white.player.number)
      results.set(bout.id, winner)
    }
    expect(results.size).toBe(n - 1)
    expect(alive.size).toBe(1)
    expect(fought.size).toBe(n)
  })

  it.each([
    [3, 1],
    [4, 0],
    [5, 3],
    [6, 2],
    [7, 1],
    [8, 0],
  ])('%i 人有 %i 個種子', (n, seeds) => {
    expect(seedCount(n)).toBe(seeds)
    const rounds = buildRounds(createBracket(roster(n), 'x'), new Map())
    const inSecond = rounds[1]!.flatMap((b) => [b.blue, b.white]).filter((e) => e.type === 'empty' && e.seed)
    expect(inSecond).toHaveLength(seeds)
  })

  it('兩個種子分在不同半區', () => {
    const pairs = [...seedPairs(createBracket(roster(6), 'x'))]
    expect(pairs.map((p) => Math.floor(p / 2)).sort()).toEqual([0, 1])
  })

  it('抽籤保留手動排好的位置', () => {
    const b = placePlayer(createBracket(roster(8), 'x'), '5', 3)
    for (let i = 0; i < 20; i++) expect(drawRemaining(b).slots[3]).toBe('5')
  })

  it('拖到有人的格子互換；從待排區拖入則原選手退回', () => {
    let b = createBracket(roster(4), 'x')
    b = placePlayer(placePlayer(b, '1', 0), '2', 1)
    b = placePlayer(b, '1', 1)
    expect(b.slots).toEqual(['2', '1', null, null])
    b = placePlayer(b, '3', 0)
    expect(b.slots).toEqual(['3', '1', null, null])
    expect(unplaced(b).map((p) => p.number)).toEqual(['2', '4'])
    b = placePlayer(b, '3', null)
    expect(b.slots).toEqual([null, '1', null, null])
  })

  it('不能放進種子組不存在的第二格', () => {
    const b = createBracket(roster(3), 'x')
    expect(placePlayer(b, '1', 1)).toBe(b)
  })

  it('勝者進入下一場', () => {
    const b = createBracket(roster(4), 'x')
    expect(nextBoutId(b, { round: 0, index: 1 })).toBe('1-0')
    expect(nextBoutId(b, { round: 1, index: 0 })).toBeNull()
  })
})

describe('臨時換對手', () => {
  const four = (): Bracket => ({ ...createBracket(roster(8), 'x'), slots: ['1', '2', '3', '4', '5', '6', '7', '8'] })
  const names = (b: Bracket, results: Map<string, Winner>, round: number) =>
    buildRounds(b, results)[round]!.map((x) =>
      [x.blue, x.white].map((e) => (e.type === 'player' ? e.player.number : e.type)).join('-'),
    )

  it('晉級的人可在同一階段互換，且只影響還沒開始的場次', () => {
    const results = new Map<string, Winner>([['0-0', 'blue'], ['0-1', 'blue'], ['0-2', 'blue']])
    const started = new Set(results.keys())
    const b = movePlayer(four(), results, started, '3', '1-2')
    expect(names(b, results, 1)).toEqual(['1-5', '3-pending'])
    expect(nextBoutId(b, { round: 0, index: 1 })).toBe('1-1')
    // 改判後仍跟著該場的勝者
    expect(names(b, new Map(results).set('0-1', 'white'), 1)).toEqual(['1-5', '4-pending'])
    // 可與尚未產生的勝者互換
    expect(names(movePlayer(b, results, started, '1', '1-3'), results, 1)).toEqual(['pending-5', '3-1'])
  })

  it('不能跳階段、不能動已開始的場次、晉級者不能退回', () => {
    const results = new Map<string, Winner>([['0-0', 'blue'], ['0-1', 'blue']])
    const b = four()
    const started = new Set([...results.keys(), '0-2'])
    expect(movePlayer(b, results, started, '1', '2-0')).toBe(b)
    expect(movePlayer(b, results, started, '1', '0-6')).toBe(b)
    expect(movePlayer(b, results, started, '7', '1-0')).toBe(b)
    expect(movePlayer(b, results, started, '7', '0-4')).toBe(b)
    expect(movePlayer(b, results, started, '5', null)).toBe(b)
    expect(movePlayer(b, results, started, '2', '0-6')).toBe(b) // 已淘汰
    expect(movePlayer(b, results, started, '1', null)).toBe(b)
    expect(movePlayer(b, results, started, '7', '0-7').slots.slice(6)).toEqual(['8', '7'])
  })

  it('種子可與晉級者互換', () => {
    const b = { ...createBracket(roster(6), 'x'), slots: ['1', null, '2', '3', '4', null, '5', '6'] }
    const results = new Map<string, Winner>([['0-1', 'blue']])
    const next = movePlayer(b, results, new Set(['0-1']), '4', '1-1')
    expect(names(next, results, 1)).toEqual(['1-4', '2-pending'])
  })

  it('隨意互換後仍打完人數減 1 場並產生唯一冠軍', () => {
    for (let n = 3; n <= 32; n++) {
      let b = drawRemaining(createBracket(roster(n), 'x'))
      const results = new Map<string, Winner>()
      const losers = new Set<string>()
      for (;;) {
        for (let k = 0; k < 4; k++) {
          const round = Math.floor(Math.random() * 5)
          const at = `${round}-${Math.floor(Math.random() * (b.slots.length / 2 ** round))}`
          b = movePlayer(b, results, new Set(results.keys()), String(1 + Math.floor(Math.random() * n)), at)
        }
        expect(unplaced(b)).toEqual([])
        const bout = buildRounds(b, results).flat().find((x) => !x.winner && x.blue.type === 'player' && x.white.type === 'player')
        if (!bout || bout.white.type !== 'player') break
        expect(losers.has(bout.white.player.number)).toBe(false)
        losers.add(bout.white.player.number)
        results.set(bout.id, 'blue')
      }
      expect(results.size).toBe(n - 1)
      expect(losers.size).toBe(n - 1)
    }
  })

  it('全部退回只退還沒比的人', () => {
    const results = new Map<string, Winner>([['0-0', 'blue']])
    expect(returnAll(four(), results, new Set(['0-0'])).slots.slice(0, 3)).toEqual(['1', '2', null])
  })
})
