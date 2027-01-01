import { MAX_PLAYERS, MIN_PLAYERS, type Player } from './bracket'
import { MAX_NAME_LENGTH } from './match'

const MAX_NUMBER_LENGTH = 10

/** Excel 在繁體中文 Windows 存的 CSV 常是 Big5，因此 UTF-8 解不開時改用 Big5。 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('big5').decode(bytes)
  }
}

interface Row {
  line: number
  cells: string[]
}

function parseRows(text: string): Row[] {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? ''
  const delimiter = ['\t', ',', ';', '，'].find((d) => firstLine.includes(d)) ?? ','
  const rows: Row[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let startLine = 1
  const endRow = () => {
    cells.push(cell.trim())
    if (cells.some((c) => c !== '')) rows.push({ line: startLine, cells })
    cells = []
    cell = ''
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === '\n') line++
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') cell += text[i++]
      else quoted = false
    } else if (ch === '"' && cell.trim() === '') {
      cell = ''
      quoted = true
    } else if (ch === delimiter) {
      cells.push(cell.trim())
      cell = ''
    } else if (ch === '\n') {
      endRow()
      startLine = line
    } else if (ch !== '\r') cell += ch
  }
  endRow()
  return rows
}

const NUMBER_HEADER = /^(選手)?(號碼|編號|序號)$|^(no\.?|number|id)$/i
const NAME_HEADER = /^(選手)?(姓名|名字|名稱)$|^name$/i

export interface ParsedPlayers {
  players: Player[]
  errors: string[]
}

/** 讀取「號碼、姓名」兩欄。標題列可有可無；有標題時也接受兩欄對調。 */
export function parsePlayers(text: string): ParsedPlayers {
  const rows = parseRows(text.replace(/^\uFEFF/, ''))
  const [a = '', b = ''] = rows[0]?.cells ?? []
  const swapped = NAME_HEADER.test(a) && NUMBER_HEADER.test(b)
  if (swapped || (NUMBER_HEADER.test(a) && NAME_HEADER.test(b))) rows.shift()

  const players: Player[] = []
  const errors: string[] = []
  const seen = new Map<string, number>()
  for (const { line, cells } of rows) {
    const [first = '', second = ''] = cells
    const number = swapped ? second : first
    const name = swapped ? first : second
    const previous = seen.get(number)
    if (!number) errors.push(`第 ${line} 列缺少號碼`)
    else if (!name) errors.push(`第 ${line} 列缺少姓名`)
    else if (number.length > MAX_NUMBER_LENGTH) errors.push(`第 ${line} 列的號碼超過 ${MAX_NUMBER_LENGTH} 個字`)
    else if (name.length > MAX_NAME_LENGTH) errors.push(`第 ${line} 列的姓名超過 ${MAX_NAME_LENGTH} 個字`)
    else if (previous !== undefined) errors.push(`第 ${line} 列的號碼「${number}」與第 ${previous} 列重複`)
    else {
      seen.set(number, line)
      players.push({ number, name })
    }
  }
  if (rows.length < MIN_PLAYERS) errors.push(`至少需要 ${MIN_PLAYERS} 位選手`)
  if (rows.length > MAX_PLAYERS) errors.push(`最多 ${MAX_PLAYERS} 位選手，檔案內有 ${rows.length} 位`)
  return { players, errors }
}
