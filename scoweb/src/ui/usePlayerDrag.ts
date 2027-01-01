import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'

const DRAG_THRESHOLD = 6

/** 比賽樹上的位置；null 為待排區，undefined 為不能放的地方 */
type Target = string | null | undefined

function targetAt(x: number, y: number): Target {
  const value = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop
  return value === 'pool' ? null : value
}

const EDGE = 64
const SPEED = 12

/** 拖到邊緣時自動捲動，才放得到畫面外的位置。電腦與平板捲動比賽樹本身，手機捲動整頁。 */
function autoScroll(x: number, y: number) {
  const tree = document.querySelector('[data-tree]')
  if (!tree || targetAt(x, y) === null) return
  const { left, right, top, bottom } = tree.getBoundingClientRect()
  if (x < left || x > right) return
  if (x < left + EDGE / 2) tree.scrollLeft -= SPEED
  else if (x > right - EDGE / 2) tree.scrollLeft += SPEED

  if (tree.scrollHeight > tree.clientHeight + 1) {
    if (y < top + EDGE) tree.scrollTop -= SPEED
    else if (y > bottom - EDGE) tree.scrollTop += SPEED
  } else {
    // 手機的選手區固定在底部，從它的上緣算起
    const pool = document.querySelector('[data-drop=pool]')?.getBoundingClientRect()
    const limit = pool && pool.width >= window.innerWidth ? pool.top : window.innerHeight
    if (y < EDGE) window.scrollBy(0, -SPEED)
    else if (y > limit - EDGE) window.scrollBy(0, SPEED)
  }
}

export interface Dragging {
  number: string
  x: number
  y: number
  over: Target
}

/**
 * 以 Pointer Events 實作拖拉，滑鼠、觸控、觸控筆共用。
 * 觸控時，沿著 touch-action 允許的方向滑動是捲動（瀏覽器送出 pointercancel），其他方向是拖拉。
 * 輕觸也在這裡判斷，因為觸控瀏覽器在拖拉後的第一次輕觸可能不送出 click。
 */
export function usePlayerDrag(
  onDrop: (number: string, at: string | null) => void,
  onTap: (number: string, at: string | null) => void,
) {
  const [dragging, setDragging] = useState<Dragging | null>(null)
  const start = useRef<{ number: string; x: number; y: number; moved: boolean } | null>(null)

  const cancel = () => {
    start.current = null
    setDragging(null)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const point = useRef({ x: 0, y: 0 })
  const active = dragging !== null
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => {
      const { x, y } = point.current
      autoScroll(x, y)
      setDragging((d) => d && { ...d, over: targetAt(x, y) })
    }, 16)
    return () => clearInterval(id)
  }, [active])

  const handlers = (number: string, at: string | null) => ({
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || !e.isPrimary) return
      start.current = { number, x: e.clientX, y: e.clientY, moved: false }
      // 按下就鎖定，快速拖動時游標離開方塊也能收到後續事件
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const s = start.current
      if (!s) return
      if (!s.moved) {
        if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < DRAG_THRESHOLD) return
        s.moved = true
      }
      point.current = { x: e.clientX, y: e.clientY }
      setDragging({ number: s.number, x: e.clientX, y: e.clientY, over: targetAt(e.clientX, e.clientY) })
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const s = start.current
      cancel()
      if (!s) return
      if (!s.moved) {
        onTap(number, at)
        return
      }
      const target = targetAt(e.clientX, e.clientY)
      if (target !== undefined) onDrop(s.number, target)
    },
    onPointerCancel: cancel,
    /** detail 為 0 表示來自鍵盤或輔助工具，其餘已由 pointerup 處理 */
    onClick(e: MouseEvent) {
      if (e.detail === 0) onTap(number, at)
    },
  })
  return { dragging, handlers }
}
