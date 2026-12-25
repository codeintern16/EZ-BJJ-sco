import { displayName, totals, type Match, type Side } from '../domain/match'
import { elapsedAt } from '../domain/timer'
import type { MatchRecord } from './storage'

type Exportable = Omit<MatchRecord, 'id' | 'finishedAt' | 'outcome' | 'method'> & Partial<MatchRecord>

export function buildExport(matches: readonly Exportable[], exportedAt: Date) {
  return {
    format: 'bjj-scoreboard',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    matches: matches.map((m) => ({
      ...m,
      finished: m.finishedAt !== undefined,
      totals: { blue: totals(m.log, 'blue'), white: totals(m.log, 'white') },
    })),
  }
}

export function currentAsExportable(match: Match, mono: number): Exportable {
  return {
    names: match.names,
    durationMs: match.timer.durationMs,
    elapsedMs: Math.round(elapsedAt(match.timer, mono)),
    log: match.log,
  }
}

export function exportFilename(names: Record<Side, string> | null, date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`
  const who = names ? `${displayName({ names }, 'blue')}-vs-${displayName({ names }, 'white')}` : '全部紀錄'
  return `bjj-${stamp}-${who.replace(/[\\/:*?"<>|\s]+/g, '_')}.json`
}

export function downloadJson(matches: readonly Exportable[], names: Record<Side, string> | null) {
  const now = new Date()
  const blob = new Blob([JSON.stringify(buildExport(matches, now), null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = exportFilename(names, now)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
