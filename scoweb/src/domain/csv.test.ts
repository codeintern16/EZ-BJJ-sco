import { describe, expect, it } from 'vitest'
import { decodeText, parsePlayers } from './csv'

const two = [
  { number: '01', name: '王小明' },
  { number: '2', name: '陳大文' },
]

describe('CSV 匯入', () => {
  it.each([
    ['有標題', '號碼,姓名\r\n01,王小明\r\n2,陳大文\r\n'],
    ['沒有標題', '01,王小明\n2,陳大文'],
    ['欄位對調', '姓名,號碼\n王小明,01\n陳大文,2'],
    ['定位字元', '01\t王小明\n2\t陳大文'],
    ['全形逗號', '01，王小明\n\n2，陳大文\n'],
    ['BOM 與引號', '\uFEFF"01","王小明"\n"2"," 陳大文 "'],
  ])('%s', (_, text) => {
    expect(parsePlayers(text)).toEqual({ players: two, errors: [] })
  })

  it('引號內可含逗號與雙引號', () => {
    expect(parsePlayers('1,"Silva, ""Zé"""\n2,B').players[0]).toEqual({ number: '1', name: 'Silva, "Zé"' })
  })

  it('指出有問題的列號', () => {
    const { errors } = parsePlayers('號碼,姓名\n1,甲\n1,乙\n,丙\n4,\n')
    expect(errors).toEqual(['第 3 列的號碼「1」與第 2 列重複', '第 4 列缺少號碼', '第 5 列缺少姓名'])
  })

  it('限制 2 到 32 人', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => `${i + 1},P${i}`).join('\n')
    expect(parsePlayers('').errors).toHaveLength(1)
    expect(parsePlayers(rows(1)).errors).toHaveLength(1)
    expect(parsePlayers(rows(32)).errors).toEqual([])
    expect(parsePlayers(rows(33)).errors).toHaveLength(1)
  })

  it('讀取 Big5', () => {
    // 「1,王小明」
    const bytes = new Uint8Array([0x31, 0x2c, 0xa4, 0xfd, 0xa4, 0x70, 0xa9, 0xfa])
    expect(decodeText(bytes)).toBe('1,王小明')
  })
})
