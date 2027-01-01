export interface Player {
  /** 選手號碼，賽程內不重複，同時作為識別。保留文字以免「007」變成「7」 */
  number: string
  name: string
}

/**
 * 單淘汰賽程。只存名單與起始位置；各場結果來自比賽紀錄，晉級由結果推算。
 * slots 長度為 2 的次方，每兩格是第一階段的一場；種子只用該組的第一格。
 */
export interface Bracket {
  /** 每次匯入都不同，用來區分新舊賽程的場次 */
  id: string
  players: Player[]
  slots: (string | null)[]
  /**
   * 臨時換對手。routes[階段][位置] = 前一階段的第幾組晉級到這裡；沒有記錄的階段照原本的順序。
   * 記錄的是「哪一組的勝者」，所以撤回結果、改判後仍然正確。
   */
  routes?: Record<number, number[]>
  /** 開賽後解除鎖定，正在調整位置 */
  unlocked?: boolean
}

export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 32

export type Winner = 'blue' | 'white'
/** 場次代號（例如 "0-1" 為第一階段第二場）對應勝方 */
export type Results = ReadonlyMap<string, Winner>

/** at 為比賽樹上的位置 "階段-位置"；slot 為起始格，靠勝場晉級到此的為 null */
export type Entrant = { at: string } & (
  | { type: 'player'; player: Player; slot: number | null }
  | { type: 'empty'; slot: number; seed: boolean }
  | { type: 'pending'; from: string }
)

export interface Bout {
  id: string
  round: number
  index: number
  /** 依階段排列的場次編號，從 1 開始 */
  order: number
  blue: Entrant
  white: Entrant
  winner: Winner | null
}

const bracketSize = (count: number) => 2 ** Math.ceil(Math.log2(count))
export const seedCount = (players: number) => bracketSize(players) - players
export const roundCount = (bracket: Bracket) => Math.log2(bracket.slots.length)
const boutId = (round: number, index: number) => `${round}-${index}`

/** 讓種子平均分散在上下半區的順序，例如 4 組時為 0、2、1、3 */
function spreadOrder(pairs: number): number[] {
  let order = [0]
  while (order.length < pairs) order = [...order.map((i) => i * 2), ...order.map((i) => i * 2 + 1)]
  return order
}

export function seedPairs(bracket: Bracket): ReadonlySet<number> {
  return new Set(spreadOrder(bracket.slots.length / 2).slice(0, seedCount(bracket.players.length)))
}

export function createBracket(players: Player[], id: string): Bracket {
  return { id, players, slots: Array<null>(bracketSize(players.length)).fill(null) }
}

function usableSlots(bracket: Bracket): number[] {
  const seeds = seedPairs(bracket)
  return bracket.slots.flatMap((_, i) => (i % 2 === 1 && seeds.has(Math.floor(i / 2)) ? [] : [i]))
}

export function unplaced(bracket: Bracket): Player[] {
  return bracket.players.filter((p) => !bracket.slots.includes(p.number))
}

/** 把選手放到某格；已有人時兩人互換。slot 為 null 時退回待排區。 */
export function placePlayer(bracket: Bracket, number: string, slot: number | null): Bracket {
  if (!bracket.players.some((p) => p.number === number)) return bracket
  const from = bracket.slots.indexOf(number)
  if (slot === null ? from < 0 : slot === from || !usableSlots(bracket).includes(slot)) return bracket
  const slots = [...bracket.slots]
  if (from >= 0) slots[from] = slot === null ? null : (slots[slot] ?? null)
  if (slot !== null) slots[slot] = number
  return { ...bracket, slots }
}

/** 抽籤：保留已排好的位置，把其餘選手隨機放進空格。 */
export function drawRemaining(bracket: Bracket, random: () => number = Math.random): Bracket {
  const pool = unplaced(bracket).map((p) => p.number)
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  const slots = [...bracket.slots]
  for (const i of usableSlots(bracket)) if (slots[i] === null) slots[i] = pool.pop() ?? null
  return { ...bracket, slots }
}

const routeOf = (bracket: Bracket, round: number, position: number) => bracket.routes?.[round]?.[position] ?? position

/** 依目前位置與結果，算出每一階段的所有場次。種子沒有第一階段的比賽。 */
export function buildRounds(bracket: Bracket, results: Results): Bout[][] {
  const seeds = seedPairs(bracket)
  const byNumber = new Map(bracket.players.map((p) => [p.number, p]))
  const rounds: Bout[][] = []
  let order = 0

  const fromSlot = (at: string, slot: number, seed: boolean): Entrant => {
    const player = byNumber.get(bracket.slots[slot] ?? '')
    return player ? { at, type: 'player', player, slot } : { at, type: 'empty', slot, seed }
  }
  const entrant = (round: number, position: number): Entrant => {
    const at = `${round}-${position}`
    if (round === 0) return fromSlot(at, position, false)
    const from = routeOf(bracket, round, position)
    if (round === 1 && seeds.has(from)) return fromSlot(at, from * 2, true)
    const bout = rounds[round - 1]!.find((b) => b.index === from)!
    const winner = bout.winner && bout[bout.winner]
    return winner?.type === 'player'
      ? { at, type: 'player', player: winner.player, slot: null }
      : { at, type: 'pending', from: bout.id }
  }

  for (let round = 0; round < roundCount(bracket); round++) {
    const bouts: Bout[] = []
    for (let index = 0; index < bracket.slots.length / 2 ** (round + 1); index++) {
      if (round === 0 && seeds.has(index)) continue
      const id = boutId(round, index)
      bouts.push({
        id,
        round,
        index,
        order: ++order,
        blue: entrant(round, index * 2),
        white: entrant(round, index * 2 + 1),
        winner: results.get(id) ?? null,
      })
    }
    rounds.push(bouts)
  }
  return rounds
}

/** 勝者會晉級到的場次；決賽為 null */
export function nextBoutId(bracket: Bracket, bout: Pick<Bout, 'round' | 'index'>): string | null {
  const round = bout.round + 1
  if (round >= roundCount(bracket)) return null
  const position = bracket.routes?.[round]?.indexOf(bout.index) ?? bout.index
  return boutId(round, Math.floor(position / 2))
}

/** 勝者是否照比賽樹原本的路線晉級，而沒有被換到別場 */
export const followsTree = (bracket: Bracket, bout: Pick<Bout, 'round' | 'index'>) =>
  nextBoutId(bracket, bout) === boutId(bout.round + 1, Math.floor(bout.index / 2))

/**
 * 移動選手；target 為 null 時退回待排區。不允許的移動會原樣傳回。
 * - 已開始或打完的場次（started）完全不動。
 * - 還沒比過的選手可以放到任何起始格，有人就互換。
 * - 已晉級的選手只能和同一階段的位置互換，避免有人跳過或多打一輪。
 */
export function movePlayer(
  bracket: Bracket,
  results: Results,
  started: ReadonlySet<string>,
  number: string,
  target: string | null,
): Bracket {
  const spots = buildRounds(bracket, results).flatMap((bouts) =>
    bouts.flatMap((bout) => [bout.blue, bout.white].map((entrant) => ({ entrant, bout }))),
  )
  // 選手可能出現在多個階段，最後一個才是目前位置
  const from = spots.findLast(({ entrant }) => entrant.type === 'player' && entrant.player.number === number)
  if (from && started.has(from.bout.id)) return bracket
  const waiting = !from || (from.entrant.type !== 'pending' && from.entrant.slot !== null)
  if (target === null) return waiting ? placePlayer(bracket, number, null) : bracket

  const to = spots.find(({ entrant }) => entrant.at === target)
  if (!to || to === from || started.has(to.bout.id)) return bracket
  if (waiting && to.entrant.type !== 'pending' && to.entrant.slot !== null) {
    return placePlayer(bracket, number, to.entrant.slot)
  }
  const { round } = to.bout
  if (!from || from.bout.round !== round || round === 0) return bracket
  const route = Array.from({ length: bracket.slots.length / 2 ** round }, (_, i) => routeOf(bracket, round, i))
  const [a, b] = [from, to].map(({ entrant }) => Number(entrant.at.split('-')[1])) as [number, number]
  ;[route[a], route[b]] = [route[b]!, route[a]!]
  return { ...bracket, routes: { ...bracket.routes, [round]: route } }
}

/** 把還沒開始比賽的選手退回待排區；尚無任何比賽時連同換過的路線一起還原。 */
export function returnAll(bracket: Bracket, results: Results, started: ReadonlySet<string>): Bracket {
  const slots = [...bracket.slots]
  for (const bout of buildRounds(bracket, results).flat()) {
    if (started.has(bout.id)) continue
    for (const e of [bout.blue, bout.white]) if (e.type === 'player' && e.slot !== null) slots[e.slot] = null
  }
  const next = { ...bracket, slots }
  if (started.size === 0) delete next.routes
  return next
}

export function roundName(round: number, rounds: number): string {
  const left = rounds - round
  if (left === 1) return '決賽'
  if (left === 2) return '準決賽'
  return `第 ${round + 1} 階段`
}

export function resultsOf(records: readonly { boutId?: string; outcome: string }[]): Map<string, Winner> {
  const results = new Map<string, Winner>()
  for (const { boutId, outcome } of records) {
    if (boutId && (outcome === 'blue' || outcome === 'white')) results.set(boutId, outcome)
  }
  return results
}

export const playerLabel = (p: Player) => `${p.number} ${p.name}`
