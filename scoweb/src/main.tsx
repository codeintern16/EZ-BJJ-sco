import '@fontsource/barlow-condensed/700.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createControl } from './store/control'
import { createStore } from './store/store'
import { App } from './ui/App'
import { AppContext } from './ui/hooks'

const store = createStore({
  storage: {
    // 每次存取才讀 window.localStorage：隱私設定封鎖時，光是取得它就會丟出例外
    getItem: (k) => window.localStorage.getItem(k),
    setItem: (k, v) => window.localStorage.setItem(k, v),
  },
  now: () => ({ mono: performance.now(), wall: Date.now() }),
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppContext value={{ store, control: createControl(store) }}>
      <App />
    </AppContext>
  </StrictMode>,
)
