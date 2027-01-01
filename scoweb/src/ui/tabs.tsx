import type { ReactNode } from 'react'

/** 分頁名稱固定，再次點選會切回已開的分頁，而不是重複開啟 */
export const TREE_TAB = { href: '#/bracket', tab: 'bjj-bracket' }
export const boutTab = (bracketId: string, boutId: string) => ({
  href: `#/bracket/${bracketId}/bout/${boutId}`,
  tab: `bjj-bout-${bracketId}-${boutId}`,
})
export const boutDisplayTab = (bracketId: string, boutId: string) => ({
  href: `#/bracket/${bracketId}/display/${boutId}`,
  tab: `bjj-display-${bracketId}-${boutId}`,
})

/** 在指定名稱的分頁開啟；被瀏覽器擋下時改在目前分頁開啟 */
export function TabLink(props: { href: string; tab: string; className: string; children: ReactNode }) {
  const { href, tab, className, children } = props
  return (
    <a
      className={className}
      href={href}
      target={tab}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return
        e.preventDefault()
        const opened = window.open(href, tab)
        if (opened) opened.focus()
        else window.location.hash = href
      }}
    >
      {children}
    </a>
  )
}
