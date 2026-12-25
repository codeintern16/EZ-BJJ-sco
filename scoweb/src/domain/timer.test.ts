import { describe, expect, it } from 'vitest'
import { createMatch, interruptMatch, reduceMatch, type Match, type MatchAction } from './match'
import { formatClock, remainingAt } from './timer'

const at = (m: Match, mono: number, action: MatchAction) => reduceMatch(m, action, { mono, wall: 0 })

describe('計時器', () => {
  it('開始、暫停、繼續只累計執行中的時間', () => {
    let m = createMatch(60_000)
    m = at(m, 1_000, { type: 'start' })
    m = at(m, 11_250, { type: 'pause' })
    expect(remainingAt(m.timer, 999_999)).toBe(49_750)
    m = at(m, 100_000, { type: 'start' })
    expect(remainingAt(m.timer, 105_000)).toBe(44_750)
    expect(m.log.map((e) => e.type === 'timer' && e.op)).toEqual(['start', 'pause', 'resume'])
  })

  it('不受系統時間變動影響', () => {
    const m = reduceMatch(createMatch(60_000), { type: 'start' }, { mono: 0, wall: 5_000_000 })
    const paused = reduceMatch(m, { type: 'pause' }, { mono: 10_000, wall: 0 })
    expect(paused.timer.elapsedMs).toBe(10_000)
  })

  it('時間到才結束，且不會低於零', () => {
    const m = at(createMatch(60_000), 0, { type: 'start' })
    expect(at(m, 59_999, { type: 'expire' })).toBe(m)
    const ended = at(m, 75_000, { type: 'expire' })
    expect(ended.timer).toMatchObject({ status: 'ended', elapsedMs: 60_000 })
    expect(at(ended, 80_000, { type: 'start' })).toBe(ended)
    expect(at(m, 75_000, { type: 'pause' }).timer.status).toBe('ended')
  })

  it('重設保留比賽時間與得分', () => {
    let m = at(createMatch(60_000), 0, { type: 'start' })
    m = at(m, 5_000, { type: 'score', side: 'blue', kind: 'mount' })
    m = at(m, 6_000, { type: 'resetTimer' })
    expect(m.timer).toEqual({ status: 'idle', durationMs: 60_000, elapsedMs: 0, anchor: null })
    expect(m.log[1]).toMatchObject({ type: 'score', undone: false, remainingMs: 55_000 })
  })

  it('只能在開始前修改時間，並拒絕無效值', () => {
    const m = createMatch(60_000)
    expect(at(m, 0, { type: 'setDuration', durationMs: 360_000 }).timer.durationMs).toBe(360_000)
    for (const durationMs of [0, -1, NaN, 100 * 60_000]) {
      expect(at(m, 0, { type: 'setDuration', durationMs })).toBe(m)
    }
    const running = at(m, 0, { type: 'start' })
    expect(at(running, 1, { type: 'setDuration', durationMs: 360_000 })).toBe(running)
  })

  it('中斷後暫停並留下紀錄', () => {
    const m = interruptMatch(at(createMatch(60_000), 0, { type: 'start' }), { mono: 0, wall: 0 })
    expect(m.timer.status).toBe('paused')
    expect(m.log.at(-1)).toMatchObject({ type: 'timer', op: 'interrupted' })
  })

  it('時鐘進位到秒', () => {
    expect([300_000, 299_001, 299_000, 1, 0].map(formatClock)).toEqual(['5:00', '5:00', '4:59', '0:01', '0:00'])
  })
})
