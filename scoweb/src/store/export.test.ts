import { expect, it } from 'vitest'
import { createMatch, reduceMatch } from '../domain/match'
import { buildExport, currentAsExportable, exportFilename } from './export'

it('匯出包含歷史與總計，未完成的比賽標示清楚', () => {
  const m = reduceMatch(createMatch(), { type: 'score', side: 'blue', kind: 'mount' }, { mono: 0, wall: 0 })
  const data = JSON.parse(JSON.stringify(buildExport([currentAsExportable(m, 0)], new Date(0))))
  expect(data).toMatchObject({ format: 'bjj-scoreboard', version: 1, exportedAt: '1970-01-01T00:00:00.000Z' })
  expect(data.matches[0]).toMatchObject({ finished: false, totals: { blue: { points: 4 }, white: { points: 0 } } })
  expect(data.matches[0].log).toHaveLength(1)
})

it('檔名去除不合法字元', () => {
  const name = exportFilename({ blue: 'A/B: C', white: '' }, new Date(2026, 0, 2, 3, 4))
  expect(name).toBe('bjj-20260102-0304-A_B_C-vs-白方.json')
})
