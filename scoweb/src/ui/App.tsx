import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import type { Apps, MatchApp } from '../store/apps'
import { BoutPage } from './Bout'
import { Bracket } from './Bracket'
import { Display } from './Display'
import { AppContext, useRoute, type Route } from './hooks'
import { Guard, Page } from './Page'
import { Records } from './Records'
import { Referee } from './Referee'
import { boutDisplayTab, boutTab, TREE_TAB } from './tabs'

const LINK =
  'flex min-h-11 items-center px-2 font-bold text-soft hover:text-white aria-[current=page]:text-white aria-[current=page]:underline underline-offset-8 decoration-2'

function NavLink(props: { href: string; current: boolean; children: ReactNode }) {
  return (
    <a className={LINK} href={props.href} aria-current={props.current ? 'page' : undefined}>
      {props.children}
    </a>
  )
}

/** 切到別頁時，提醒臨時計分的時間還在走 */
function RunningMark({ app }: { app: MatchApp }) {
  const { match } = useSyncExternalStore(app.store.subscribe, app.store.getState)
  if (match.timer.status !== 'running') return null
  return (
    <span className="ml-1.5 size-2.5 rounded-full bg-gold">
      <span className="sr-only">（計時中）</span>
    </span>
  )
}

function Header({ page, quick }: { page: Route['page']; quick: MatchApp }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 border-b border-line px-3">
      <nav aria-label="主選單" className="flex flex-wrap">
        <NavLink href="#/" current={page === 'quick'}>
          臨時計分
          <RunningMark app={quick} />
        </NavLink>
        <NavLink href="#/records" current={page === 'records'}>
          臨時紀錄
        </NavLink>
        <NavLink href="#/bracket" current={page === 'tree'}>
          賽程
        </NavLink>
        {page !== 'tree' && (
          <NavLink href="#/display" current={false}>
            觀眾畫面
          </NavLink>
        )}
      </nav>
      {page !== 'tree' && (
        <a className={`${LINK} max-sm:hidden`} href="#/display" target="_blank" rel="noreferrer">
          在新視窗開啟觀眾畫面
        </a>
      )}
    </header>
  )
}

function TreePage({ tree }: { tree: Apps['tree'] }) {
  const state = useSyncExternalStore(tree.store.subscribe, tree.store.getState)
  return (
    <Guard state={state} control={tree.control} onDismiss={() => tree.store.dismissNotice()} subject="賽程">
      <Bracket tree={tree} />
    </Guard>
  )
}

/** 分頁標題與名稱：標題方便辨認場次，名稱讓其他分頁能切換過來 */
function useTabIdentity(route: Route, apps: Apps) {
  const { rounds } = useSyncExternalStore(apps.tree.store.subscribe, apps.tree.store.getState)
  let title = '柔術計分板'
  let name = ''
  if (route.page === 'tree') {
    title = '賽程'
    name = TREE_TAB.tab
  } else if (route.page === 'bout' || route.page === 'boutDisplay') {
    const order = rounds.flat().find((b) => b.id === route.boutId)?.order
    const display = route.page === 'boutDisplay'
    title = `${order ? `第 ${order} 場` : '場次'}${display ? '（觀眾）' : ''}`
    name = (display ? boutDisplayTab : boutTab)(route.bracketId, route.boutId).tab
  }
  useEffect(() => {
    document.title = title
    window.name = name
  }, [title, name])
}

export function App({ apps }: { apps: Apps }) {
  const route = useRoute()
  useTabIdentity(route, apps)

  if (route.page === 'bout' || route.page === 'boutDisplay') {
    return (
      <BoutPage apps={apps} bracketId={route.bracketId} boutId={route.boutId} display={route.page === 'boutDisplay'} />
    )
  }
  if (route.page === 'tree') {
    return (
      <div className="bg-court md:flex md:h-svh md:flex-col">
        <Header page="tree" quick={apps.quick} />
        <TreePage tree={apps.tree} />
      </div>
    )
  }
  return (
    <AppContext value={apps.quick}>
      {route.page === 'display' ? (
        <Display
          back={
            <a className="btn" href="#/">
              裁判介面
            </a>
          }
        />
      ) : (
        <>
          <Header page={route.page} quick={apps.quick} />
          <Page
            subject="臨時計分"
            display={
              <a className="btn" href="#/display">
                只看觀眾畫面
              </a>
            }
          >
            {route.page === 'records' ? <Records /> : <Referee />}
          </Page>
        </>
      )}
    </AppContext>
  )
}
