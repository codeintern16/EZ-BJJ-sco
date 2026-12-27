import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createControl } from '../store/control'
import { createStore } from '../store/store'
import { App } from './App'
import { AppContext } from './hooks'

function open() {
  const store = createStore({
    storage: localStorage,
    now: () => ({ mono: performance.now(), wall: Date.now() }),
  })
  render(
    <AppContext value={{ store, control: createControl(store) }}>
      <App />
    </AppContext>,
  )
  return store
}
const guard = () => act(() => new Promise((r) => setTimeout(r, 270)))
const blue = () => within(screen.getByRole('region', { name: '藍方' }))

beforeEach(() => {
  localStorage.clear()
  window.location.hash = '#/'
  window.scrollTo = vi.fn()
})
afterEach(cleanup)

it('得分需經確認才寫入，取消則不寫入，並可撤銷', async () => {
  const user = userEvent.setup()
  open()
  await user.click(blue().getByRole('button', { name: /過腿/ }))
  expect(blue().getByLabelText('藍方 0 分')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: '取消' }))
  expect(blue().getByLabelText('藍方 0 分')).toBeTruthy()

  await user.click(blue().getByRole('button', { name: /過腿/ }))
  await user.click(screen.getByRole('button', { name: '確認紀錄' })) // 太快：視為誤觸
  expect(blue().getByLabelText('藍方 0 分')).toBeTruthy()
  await guard()
  await user.click(screen.getByRole('button', { name: '確認紀錄' }))
  expect(blue().getByLabelText('藍方 3 分')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: /撤銷上一筆：藍方 過腿/ }))
  expect(blue().getByLabelText('藍方 0 分')).toBeTruthy()
  expect(screen.getByText('已撤銷')).toBeTruthy()
})

it('待確認時仍可暫停計時', async () => {
  const user = userEvent.setup()
  const store = open()
  await user.click(screen.getByRole('button', { name: '開始' }))
  await user.click(blue().getByRole('button', { name: /騎乘/ }))
  await user.click(screen.getByRole('button', { name: '暫停' }))
  expect(store.getState().match.timer.status).toBe('paused')
  expect(screen.getByRole('button', { name: '確認紀錄' })).toBeTruthy()
})

it('設定姓名與時間，儲存後可在紀錄頁看到', async () => {
  const user = userEvent.setup()
  const store = open()
  await user.type(screen.getByLabelText('藍方選手姓名'), '甲{Enter}')
  await user.clear(screen.getByLabelText('分鐘'))
  await user.type(screen.getByLabelText('分鐘'), '2')
  await user.click(screen.getByRole('button', { name: '套用' }))
  expect(screen.getByRole('timer').textContent).toBe('2:00')

  const save = screen.getByRole<HTMLButtonElement>('button', { name: '儲存並開始新比賽' })
  expect(save.disabled).toBe(true)
  await user.click(screen.getByRole('radio', { name: '藍方勝' }))
  await user.selectOptions(screen.getByLabelText('獲勝方式'), '降伏')
  await user.click(save)
  expect(store.getState().records).toHaveLength(1)

  await user.click(screen.getByRole('link', { name: '紀錄' }))
  act(() => {
    window.location.hash = '#/records'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(await screen.findByText('藍方勝（降伏）')).toBeTruthy()
  expect(screen.getByText('甲')).toBeTruthy()
})

it('時間可加減 1 分鐘，且不低於下限', async () => {
  const user = userEvent.setup()
  open()
  await user.click(screen.getByRole('button', { name: '增加 1 分鐘' }))
  expect(screen.getByRole('timer').textContent).toBe('6:00')
  const minus = screen.getByRole<HTMLButtonElement>('button', { name: '減少 1 分鐘' })
  for (let i = 0; i < 5; i++) await user.click(minus)
  expect(screen.getByRole('timer').textContent).toBe('1:00')
  expect(minus.disabled).toBe(true)
})

it('DQ 經確認後停錶，並帶入對手勝', async () => {
  const user = userEvent.setup()
  const store = open()
  await user.click(screen.getByRole('button', { name: '開始' }))
  await user.click(blue().getByRole('button', { name: 'DQ 取消資格' }))
  expect(store.getState().match.timer.status).toBe('running')
  await guard()
  await user.click(screen.getByRole('button', { name: '確認取消資格' }))
  expect(store.getState().match.timer.status).toBe('paused')
  expect(screen.getByRole<HTMLInputElement>('radio', { name: '白方勝' }).checked).toBe(true)
  await user.click(screen.getByRole('button', { name: '儲存並開始新比賽' }))
  expect(store.getState().records[0]).toMatchObject({ outcome: 'white', method: 'disqualification' })
  expect(screen.getByRole<HTMLInputElement>('radio', { name: '白方勝' }).checked).toBe(false)
})
