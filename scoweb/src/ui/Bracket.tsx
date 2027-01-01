import { useState, useSyncExternalStore, type ChangeEvent } from 'react'
import {
  createBracket,
  drawRemaining,
  followsTree,
  MAX_PLAYERS,
  movePlayer,
  nextBoutId,
  playerLabel,
  returnAll,
  roundName,
  seedCount,
  unplaced,
  type Bout,
  type Bracket as BracketData,
  type Entrant,
  type Player,
} from '../domain/bracket'
import { decodeText, parsePlayers, type ParsedPlayers } from '../domain/csv'
import { totals, type Side } from '../domain/match'
import { formatClock, type Timer } from '../domain/timer'
import type { Apps } from '../store/apps'
import { downloadJson } from '../store/export'
import { readyNames, type BoutState, type TreeState, type TreeStore } from '../store/treeStore'
import { useRemaining } from './hooks'
import { boutTab, TabLink } from './tabs'
import { usePlayerDrag, type Dragging } from './usePlayerDrag'

function ImportPanel({ store, replacing, onDone }: { store: TreeStore; replacing: boolean; onDone: () => void }) {
  const [file, setFile] = useState<({ name: string } & ParsedPlayers) | null>(null)
  const [failed, setFailed] = useState(false)

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget
    const chosen = input.files?.[0]
    if (!chosen) return
    try {
      const text = decodeText(new Uint8Array(await chosen.arrayBuffer()))
      setFile({ name: chosen.name, ...parsePlayers(text) })
      setFailed(false)
    } catch {
      setFile(null)
      setFailed(true)
    }
    input.value = '' // 修改同一個檔案後可以再選一次
  }
  const players = file?.players ?? []
  const seeds = players.length > 1 ? seedCount(players.length) : 0

  return (
    <section aria-label="匯入選手" className="max-w-2xl">
      <h2 className="text-xl font-black">{replacing ? '匯入新名單' : '匯入選手名單'}</h2>
      <p className="mt-2 text-soft">CSV 檔，兩欄：號碼、姓名。一次一個組別，2 到 {MAX_PLAYERS} 人。</p>
      <pre className="mt-3 w-fit rounded-md border border-line bg-panel px-4 py-3 text-sm">
        {'號碼,姓名\n1,王小明\n2,陳大文'}
      </pre>
      <div className="mt-4 flex flex-wrap gap-2">
        <label className="btn btn-gold has-focus-visible:outline-3 has-focus-visible:outline-white">
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={(e) => void choose(e)} />
          選擇 CSV 檔
        </label>
        {replacing && (
          <button className="btn" onClick={onDone}>
            返回賽程
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="mt-4 text-gold">
          無法讀取這個檔案，請重新選擇。
        </p>
      )}
      {file && file.errors.length > 0 && (
        <div role="alert" className="mt-5">
          <p className="font-bold text-gold">「{file.name}」有問題，修正後再選一次：</p>
          <ul className="mt-2 list-disc pl-6">
            {file.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {file && file.errors.length === 0 && (
        <div className="mt-6">
          <p className="font-bold">
            {players.length} 位選手，共 {players.length - 1} 場
            {seeds > 0 && `，${seeds} 位種子直接進第二階段`}
          </p>
          <ol className="mt-3 max-h-72 overflow-y-auto border-y border-line" tabIndex={0} aria-label="名單預覽">
            {players.map((p) => (
              <li key={p.number} className="flex gap-4 border-b border-line py-2 last:border-0">
                <span className="digits w-14 shrink-0 text-right text-xl leading-tight">{p.number}</span>
                <span className="min-w-0 wrap-anywhere">{p.name}</span>
              </li>
            ))}
          </ol>
          {replacing && <p className="mt-4 font-bold text-gold">建立後，目前的賽程與所有結果會被刪除。需要保留請先匯出 JSON。</p>}
          <button
            className="btn btn-gold mt-4"
            onClick={() => {
              if (store.replace(createBracket(players, Date.now().toString(36)))) onDone()
            }}
          >
            {replacing ? '刪除舊賽程並建立' : '建立賽程'}
          </button>
        </div>
      )}
    </section>
  )
}

interface Arranging {
  selected: string | null
  dragging: Dragging | null
  handlers: ReturnType<typeof usePlayerDrag>['handlers']
  onTarget: (at: string | null) => void
}

function PlayerBlock({ player, at, arranging }: { player: Player; at: string | null; arranging: Arranging }) {
  const { selected, dragging, handlers } = arranging
  // 右欄上下滑、手機底部左右滑；往比賽樹的方向移動就是拖拉
  const touch = at === null ? 'touch-pan-x md:touch-pan-y' : ''
  return (
    <button
      type="button"
      aria-pressed={selected === player.number}
      {...handlers(player.number, at)}
      className={`${touch} flex min-h-11 w-full min-w-0 cursor-grab items-center gap-2 rounded-md border border-transparent bg-player pr-3 text-left text-white select-none hover:border-white aria-pressed:border-gold aria-pressed:bg-gold aria-pressed:text-ink ${
        dragging?.number === player.number ? 'opacity-40' : ''
      }`}
    >
      <span
        aria-hidden
        className={`${at === null ? '' : 'touch-none'} flex min-h-11 w-8 shrink-0 items-center justify-center opacity-70`}
      >
        ⠿
      </span>
      <span className="digits shrink-0 text-xl">{player.number}</span>
      <span className="min-w-0 flex-1 truncate font-bold">{player.name}</span>
    </button>
  )
}

function EntrantRow(props: {
  entrant: Entrant
  side: Side
  bout: Bout
  live: BoutState | undefined
  orders: ReadonlyMap<string, number>
  arranging: Arranging | null
}) {
  const { entrant, side, bout, live } = props
  // 已開始或打完的場次不能動
  const arranging = live ? null : props.arranging
  const over = arranging?.dragging?.over === entrant.at
  const lost = bout.winner !== null && bout.winner !== side
  const log = live?.record?.log ?? live?.match?.log
  const score = log && totals(log, side)
  const text =
    entrant.type === 'pending'
      ? `第 ${props.orders.get(entrant.from)} 場勝者`
      : entrant.type === 'empty' && entrant.seed
        ? '種子位'
        : '空位'

  let content
  if (arranging && entrant.type === 'player') {
    content = <PlayerBlock player={entrant.player} at={entrant.at} arranging={arranging} />
  } else if (arranging && (entrant.type === 'empty' || arranging.selected)) {
    content = (
      <button
        type="button"
        onClick={() => arranging.onTarget(entrant.at)}
        className={`min-h-11 w-full rounded-md border border-dashed px-3 text-left ${
          arranging.selected ? 'border-gold text-gold' : 'border-soft text-soft'
        }`}
      >
        {text}
      </button>
    )
  } else if (entrant.type === 'player') {
    content = (
      <p className={`flex min-h-11 items-center gap-2 pr-2 ${lost ? 'text-soft' : 'font-bold'}`}>
        <span className="digits shrink-0 text-xl">{entrant.player.number}</span>
        <span className="min-w-0 flex-1 truncate" title={entrant.player.name}>
          {entrant.player.name}
        </span>
        {bout.winner === side && <span className="shrink-0 rounded-sm bg-white px-1.5 text-sm text-ink">勝</span>}
        {score && <span className="digits shrink-0 text-2xl">{score.disqualified ? 'DQ' : score.points}</span>}
      </p>
    )
  } else {
    content = <p className="flex min-h-11 items-center text-soft">{text}</p>
  }
  return (
    <div
      data-drop={arranging ? entrant.at : undefined}
      className={`border-l-6 py-1 pr-1 pl-2 ${side === 'blue' ? 'border-gi-blue' : 'border-gi-white'} ${over ? 'bg-gold/30' : ''}`}
    >
      {content}
    </div>
  )
}

function LiveClock({ timer }: { timer: Timer }) {
  const remaining = useRemaining(timer)
  return (
    <span className="flex items-center gap-1.5 text-sm">
      {timer.status === 'running' && <span aria-hidden className="size-2.5 rounded-full bg-gold" />}
      <span className="digits text-xl">{formatClock(remaining)}</span>
      {timer.status === 'paused' ? '暫停' : timer.status === 'idle' ? '未開錶' : remaining <= 0 ? '時間到' : ''}
    </span>
  )
}

function Tree({ state, bracket, arranging }: { state: TreeState; bracket: BracketData; arranging: Arranging | null }) {
  const { rounds, bouts: live } = state
  const orders = new Map(rounds.flat().map((b) => [b.id, b.order]))
  const rows = bracket.slots.length / 2

  return (
    <div data-tree className="overflow-x-auto pb-4 md:min-h-0 md:flex-1 md:overflow-auto md:overscroll-contain" role="region" aria-label="比賽樹" tabIndex={0}>
      <div className="flex w-max gap-8">
        {rounds.map((bouts, round) => (
          <section key={round} aria-label={roundName(round, rounds.length)} className="flex w-56 flex-col">
            <h2
              className={`z-10 bg-court pb-3 font-black md:sticky md:top-0 ${round + 1 < rounds.length ? '-mr-8' : ''}`}
            >
              {roundName(round, rounds.length)}
            </h2>
            <ol className="grid flex-1 grid-cols-[minmax(0,1fr)]" style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
              {bouts.map((bout) => {
                const span = 2 ** round
                const status = live.get(bout.id)
                const match = status?.match
                const ready = readyNames(state, bout.id) !== null
                return (
                  <li
                    key={bout.id}
                    style={{ gridRow: `${bout.index * span + 1} / span ${span}` }}
                    className="relative flex items-center py-2"
                  >
                    {round + 1 < rounds.length && followsTree(bracket, bout) && (
                      <span
                        aria-hidden
                        className={`absolute left-full h-1/2 w-4 border-r-2 border-line ${
                          bout.index % 2 === 0 ? 'top-1/2 border-t-2' : 'bottom-1/2 border-b-2'
                        }`}
                      />
                    )}
                    {rounds[round - 1]?.some(
                      (b) => Math.floor(b.index / 2) === bout.index && followsTree(bracket, b),
                    ) && (
                      <span aria-hidden className="absolute top-1/2 right-full w-4 border-t-2 border-line" />
                    )}
                    <article
                      aria-label={`第 ${bout.order} 場`}
                      className={`w-full overflow-hidden rounded-md border bg-panel ${match ? 'border-gold' : 'border-line'}`}
                    >
                      <EntrantRow entrant={bout.blue} side="blue" {...{ bout, live: status, orders, arranging }} />
                      <EntrantRow entrant={bout.white} side="white" {...{ bout, live: status, orders, arranging }} />
                      {round + 1 < rounds.length && !followsTree(bracket, bout) && (
                        <p className="border-t border-line px-3 py-1 text-sm text-gold">
                          勝者改到第 {orders.get(nextBoutId(bracket, bout)!)} 場
                        </p>
                      )}
                      <div className="flex min-h-11 items-center justify-between border-t border-line pl-3">
                        <span className="text-sm text-soft">第 {bout.order} 場</span>
                        {match && <LiveClock timer={match.timer} />}
                        {(status || ready) && (
                          <TabLink
                            {...boutTab(bracket.id, bout.id)}
                            className={`flex min-h-11 items-center px-3 font-bold ${status?.record ? '' : 'text-gold'}`}
                          >
                            {match ? '切換過去' : status?.record ? '查看結果' : '開始計分'}
                          </TabLink>
                        )}
                      </div>
                    </article>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}

function champion(rounds: Bout[][]): Player | null {
  const final = rounds.at(-1)?.[0]
  const winner = final?.winner && final[final.winner]
  return winner?.type === 'player' ? winner.player : null
}

export function Bracket({ tree }: { tree: Apps['tree'] }) {
  const { store } = tree
  const state = useSyncExternalStore(store.subscribe, store.getState)
  const { bracket, bouts, rounds } = state
  const [importing, setImporting] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [rejected, setRejected] = useState(false)
  const place = (number: string, at: string | null) => {
    setSelected(null)
    const moved = store.edit((b, results, started) => movePlayer(b, results, started, number, at))
    setRejected(!moved && at !== null)
  }
  const tap = (number: string, at: string | null) => {
    setRejected(false)
    if (selected === number) setSelected(null)
    else if (selected && at !== null) place(selected, at)
    else setSelected(number)
  }
  const { dragging, handlers } = usePlayerDrag(place, tap)
  const running = [...bouts.values()].filter((b) => b.match).length

  if (!bracket || (importing && running === 0)) {
    return (
      <main className="px-4 py-6 md:min-h-0 md:flex-1 md:overflow-y-auto md:px-6">
        <h1 className="mb-6 text-2xl font-black">賽程</h1>
        <ImportPanel store={store} replacing={bracket !== null} onDone={() => setImporting(false)} />
      </main>
    )
  }

  const records = rounds.flat().flatMap((b) => bouts.get(b.id)?.record ?? [])
  const pool = unplaced(bracket)
  const started = bouts.size > 0
  const unlocked = bracket.unlocked === true
  const winner = champion(rounds)
  const arranging: Arranging | null =
    started && !unlocked
      ? null
      : {
          selected,
          dragging,
          handlers,
          onTarget(at) {
            if (selected) place(selected, at)
          },
        }
  const draggedPlayer = dragging && bracket.players.find((p) => p.number === dragging.number)
  const canReturn = rounds
    .flat()
    .some((b) => !bouts.has(b.id) && [b.blue, b.white].some((e) => e.type === 'player' && e.slot !== null))
  const selectedPlaced = selected !== null && bracket.slots.includes(selected)
  const run = (action: () => void) => () => {
    setSelected(null)
    setRejected(false)
    action()
  }

  return (
    <main className="flex md:min-h-0 md:flex-1">
      <div className={`min-w-0 flex-1 px-4 py-6 md:flex md:flex-col md:px-6 md:pb-0 ${arranging ? 'max-md:pb-64' : ''}`}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black">賽程</h1>
            <p className="text-soft">
              {bracket.players.length} 人，已完成 {records.length} / {bracket.players.length - 1} 場
              {running > 0 && `，進行中 ${running} 場`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {unlocked ? (
              <button
                className="btn btn-gold"
                disabled={pool.length > 0}
                onClick={run(() => store.setUnlocked(false))}
              >
                重新鎖定
              </button>
            ) : (
              started &&
              !winner && (
                <button className="btn" onClick={run(() => store.setUnlocked(true))}>
                  解除鎖定
                </button>
              )
            )}
            <button className="btn" onClick={() => downloadJson(records, null, bracket)}>
              匯出賽程 JSON
            </button>
            <button className="btn btn-gold" disabled={running > 0} onClick={() => setImporting(true)}>
              匯入新名單
            </button>
          </div>
        </div>

        {winner && (
          <p role="status" className="mb-6 rounded-md bg-gold px-5 py-4 text-2xl font-black wrap-anywhere text-ink">
            冠軍：{playerLabel(winner)}
          </p>
        )}
        {unlocked && (
          <p role="status" className="mb-5 rounded-md border border-gold px-4 py-3">
            <strong className="text-gold">目前可調整位置。</strong>
            {pool.length > 0
              ? `還有 ${pool.map(playerLabel).join('、')} 沒排入，排完才能重新鎖定。`
              : '拖到另一位選手身上就會互換。重新鎖定後才能開始新的場次；進行中的場次不受影響。'}
          </p>
        )}
        {rejected && (
          <p role="alert" className="mb-5 font-bold text-gold">
            不能放在這裡。已晉級的選手只能和同一階段、還沒開始的位置互換。
          </p>
        )}

        <Tree state={state} bracket={bracket} arranging={arranging} />
      </div>

        {arranging && (
          <aside
            aria-label="待排選手"
            data-drop="pool"
            className={`shrink-0 border-bench-line bg-bench max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:border-t-2 max-md:pb-[env(safe-area-inset-bottom)] md:w-72 md:border-l-2 ${
              dragging?.over === null ? 'outline-3 -outline-offset-3 outline-gold' : ''
            }`}
          >
            <div className="flex flex-col md:h-full">
              <div className="border-b border-bench-line p-3 md:p-4">
                <h2 className="mb-2 font-black">待排選手（{pool.length} 人）</h2>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
                  <button
                    className={`btn px-2 ${pool.length > 0 ? 'btn-gold' : ''}`}
                    disabled={pool.length === 0}
                    onClick={run(() => store.edit((b) => drawRemaining(b)))}
                  >
                    抽籤填滿空位
                  </button>
                  <button
                    className="btn px-2"
                    disabled={!canReturn}
                    onClick={run(() => store.edit((b, results, started) => returnAll(b, results, started)))}
                  >
                    全部退回
                  </button>
                </div>
              </div>
              {pool.length > 0 && (
                <ul
                  aria-label="待排名單"
                  className="flex gap-2 p-3 max-md:overflow-x-auto md:min-h-0 md:overscroll-contain md:p-4 md:flex-col md:overflow-y-auto"
                >
                  {pool.map((p) => (
                    <li key={p.number} className="min-w-0 max-md:w-40 max-md:shrink-0">
                      <PlayerBlock player={p} at={null} arranging={arranging} />
                    </li>
                  ))}
                </ul>
              )}
              {selectedPlaced ? (
                <button className="min-h-11 px-3 text-left font-bold text-gold md:px-4" onClick={() => place(selected, null)}>
                  把選取的選手退回這裡
                </button>
              ) : (
                <p role="status" className="p-3 text-sm text-soft md:px-4">
                  {selected
                    ? '已選取，點比賽樹上的位置放入。'
                    : pool.length > 0
                      ? '拖進比賽樹，或先點選手再點位置。'
                      : unlocked
                        ? '全部排好了。拖到這裡可退回。'
                        : '全部排好了，可以開始比賽。拖到這裡可退回。'}
                </p>
              )}
            </div>
          </aside>
        )}

      {dragging && draggedPlayer && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 max-w-60 truncate rounded-md bg-player px-4 py-2 font-bold text-white shadow-lg outline-2 outline-gold"
          style={{ left: dragging.x + 10, top: dragging.y + 10 }}
        >
          {playerLabel(draggedPlayer)}
        </div>
      )}
    </main>
  )
}
