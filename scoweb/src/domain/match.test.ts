import { describe, expect, it } from 'vitest'
import { createMatch, lastUndoable, reduceMatch, totals, type Match, type MatchAction } from './match'

const now = { mono: 0, wall: 0 }
const run = (actions: MatchAction[], start: Match = createMatch()) =>
  actions.reduce((m, a) => reduceMatch(m, a, now), start)

describe('計分', () => {
  it.each([
    ['takedown', 2],
    ['sweep', 2],
    ['kneeOnBelly', 2],
    ['guardPass', 3],
    ['mount', 4],
    ['backControl', 4],
  ] as const)('%s 加 %i 分，且只加給該方', (kind, points) => {
    const m = run([{ type: 'score', side: 'blue', kind }])
    expect(totals(m.log, 'blue')).toEqual({ points, advantages: 0, penalties: 0, disqualified: false })
    expect(totals(m.log, 'white')).toEqual({ points: 0, advantages: 0, penalties: 0, disqualified: false })
  })

  it('優勢與犯規獨立累計，犯規不影響對手', () => {
    const penalty = { type: 'score', side: 'white', kind: 'penalty' } as const
    const m = run([penalty, penalty, penalty, { type: 'score', side: 'white', kind: 'advantage' }])
    expect(totals(m.log, 'white')).toEqual({ points: 0, advantages: 1, penalties: 3, disqualified: false })
    expect(totals(m.log, 'blue')).toEqual({ points: 0, advantages: 0, penalties: 0, disqualified: false })
  })
})

describe('撤銷', () => {
  it('依序撤銷得分，略過計時與改名，並保留原紀錄', () => {
    let m = run([
      { type: 'score', side: 'blue', kind: 'mount' },
      { type: 'score', side: 'white', kind: 'sweep' },
      { type: 'start' },
      { type: 'rename', side: 'blue', name: '甲' },
      { type: 'undo' },
    ])
    expect(totals(m.log, 'white').points).toBe(0)
    expect(totals(m.log, 'blue').points).toBe(4)
    expect(m.timer.status).toBe('running')
    m = run([{ type: 'undo' }], m)
    expect(totals(m.log, 'blue').points).toBe(0)
    expect(m.log.filter((e) => e.type === 'score')).toHaveLength(2)
    expect(lastUndoable(m.log)).toBeUndefined()
    expect(run([{ type: 'undo' }], m)).toBe(m)
  })
})

describe('選手姓名', () => {
  it('去除空白；未變更時不產生紀錄', () => {
    const m = run([{ type: 'rename', side: 'white', name: '  乙  ' }])
    expect(m.names.white).toBe('乙')
    expect(run([{ type: 'rename', side: 'white', name: '乙' }], m)).toBe(m)
  })
})

describe('取消資格', () => {
  const dq = { type: 'score', side: 'blue', kind: 'disqualification' } as const
  it('停錶並記錄，不改變雙方分數，可撤銷，不重複記錄', () => {
    const m = run([{ type: 'score', side: 'blue', kind: 'mount' }, { type: 'start' }, dq])
    expect(m.timer.status).toBe('paused')
    expect(totals(m.log, 'blue')).toEqual({ points: 4, advantages: 0, penalties: 0, disqualified: true })
    expect(totals(m.log, 'white')).toEqual({ points: 0, advantages: 0, penalties: 0, disqualified: false })
    expect(run([dq], m)).toBe(m)
    const undone = run([{ type: 'undo' }], m)
    expect(totals(undone.log, 'blue')).toMatchObject({ points: 4, disqualified: false })
  })

  it('累計犯規不會自動取消資格', () => {
    const penalty = { type: 'score', side: 'blue', kind: 'penalty' } as const
    const m = run([penalty, penalty, penalty, penalty])
    expect(totals(m.log, 'blue').disqualified).toBe(false)
  })
})
