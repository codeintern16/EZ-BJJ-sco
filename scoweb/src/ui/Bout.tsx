import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { nextBoutId, type Bout } from '../domain/bracket'
import type { Apps } from '../store/apps'
import { readyNames, type TreeState } from '../store/treeStore'
import { Display } from './Display'
import { AppContext, useApp } from './hooks'
import { Page } from './Page'
import { RecordSummary } from './Records'
import { Referee } from './Referee'
import { boutDisplayTab, boutTab, TabLink, TREE_TAB } from './tabs'

const LINK = 'flex min-h-11 items-center gap-1.5 px-2 font-bold whitespace-nowrap text-soft hover:text-white'

/** 在比賽樹與其他進行中的場次之間切換 */
function BoutHeader({ state, bracketId, boutId }: { state: TreeState; bracketId: string; boutId: string }) {
  const open = state.rounds.flat().filter((b) => b.id === boutId || state.bouts.get(b.id)?.match)
  return (
    <header className="flex items-center justify-between gap-x-4 border-b border-line px-3">
      <nav aria-label="切換場次" className="flex min-w-0 overflow-x-auto">
        <TabLink {...TREE_TAB} className={LINK}>
          比賽樹
        </TabLink>
        {open.map((b) =>
          b.id === boutId ? (
            <span key={b.id} aria-current="page" className={`${LINK} text-white underline decoration-2 underline-offset-8`}>
              第 {b.order} 場
            </span>
          ) : (
            <TabLink key={b.id} {...boutTab(bracketId, b.id)} className={LINK}>
              第 {b.order} 場
              {state.bouts.get(b.id)?.match?.timer.status === 'running' && (
                <span className="size-2.5 rounded-full bg-gold">
                  <span className="sr-only">（計時中）</span>
                </span>
              )}
            </TabLink>
          ),
        )}
      </nav>
      <TabLink {...boutDisplayTab(bracketId, boutId)} className={LINK}>
        觀眾畫面
      </TabLink>
    </header>
  )
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-lg px-6 py-20">
      <h1 className="text-2xl font-black">{title}</h1>
      <div className="mt-3 text-soft">{children}</div>
      <div className="mt-6">
        <TabLink {...TREE_TAB} className="btn">
          回到比賽樹
        </TabLink>
      </div>
    </main>
  )
}

function BoutContent({ tree, bout }: { tree: TreeState; bout: Bout }) {
  const { store, state } = useApp()
  const [reopening, setReopening] = useState(false)
  const record = state.records[0]

  if (state.abandoned) {
    return (
      <Message title={`已放棄第 ${bout.order} 場`}>
        <p>得分與歷史已清除。可以關閉這個分頁，或重新開始這一場。</p>
        <button className="btn btn-gold mt-4" onClick={() => store.restart()}>
          重新開始這場
        </button>
      </Message>
    )
  }
  if (!record) return <Referee />

  const next = tree.bracket && nextBoutId(tree.bracket, bout)
  const blocked = next !== null && tree.bouts.has(next)
  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black">第 {bout.order} 場結果</h1>
        <TabLink {...TREE_TAB} className="btn btn-gold">
          回到比賽樹
        </TabLink>
      </div>
      <RecordSummary record={record} />
      <div className="mt-8 border-t border-line pt-5">
        <h2 className="font-bold">結果有誤？</h2>
        <p className="mt-1 text-soft">
          {blocked
            ? '勝者的下一場已經開始，不能再撤回。'
            : '撤回後會刪除這個結果，並以原本的比分和時間重新打開計分板。'}
        </p>
        {!blocked && (
          <div className="mt-3 flex flex-wrap gap-2">
            {reopening ? (
              <>
                <button
                  className="btn btn-gold"
                  onClick={() => {
                    setReopening(false)
                    store.reopen()
                  }}
                >
                  確認撤回
                </button>
                <button className="btn" onClick={() => setReopening(false)}>
                  取消
                </button>
              </>
            ) : (
              <button className="btn" onClick={() => setReopening(true)}>
                撤回結果
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  )
}

/** 賽程中某一場的分頁：計分板、結果，或觀眾畫面 */
export function BoutPage(props: { apps: Apps; bracketId: string; boutId: string; display: boolean }) {
  const { apps, bracketId, boutId, display } = props
  const { store } = apps.tree
  const tree = useSyncExternalStore(store.subscribe, store.getState)
  const bout = tree.rounds.flat().find((b) => b.id === boutId)

  if (tree.bracket?.id !== bracketId || !bout) {
    return <Message title="找不到這一場">這一場屬於已被取代的賽程，可以關閉這個分頁。</Message>
  }
  if (!tree.bouts.has(boutId) && !readyNames(tree, boutId)) {
    return <Message title={`第 ${bout.order} 場還不能開始`}>要先排完所有選手、等前面的場次分出勝負，而且比賽樹沒有解除鎖定。</Message>
  }
  return (
    <AppContext key={`${bracketId}:${boutId}`} value={apps.bout(bracketId, boutId)}>
      {display ? (
        <Display
          back={
            <TabLink {...boutTab(bracketId, boutId)} className="btn">
              裁判介面
            </TabLink>
          }
        />
      ) : (
        <>
          <BoutHeader state={tree} bracketId={bracketId} boutId={boutId} />
          <Page
            subject={`第 ${bout.order} 場`}
            display={
              <TabLink {...boutDisplayTab(bracketId, boutId)} className="btn">
                只看觀眾畫面
              </TabLink>
            }
          >
            <BoutContent tree={tree} bout={bout} />
          </Page>
        </>
      )}
    </AppContext>
  )
}
