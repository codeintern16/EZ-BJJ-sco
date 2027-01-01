import '@fontsource/barlow-condensed/700.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApps } from './store/apps'
import { App } from './ui/App'

const apps = createApps({
  // 每次存取才讀 window.localStorage：隱私設定封鎖時，光是取得它就會丟出例外
  getItem: (k) => window.localStorage.getItem(k),
  setItem: (k, v) => window.localStorage.setItem(k, v),
  removeItem: (k) => window.localStorage.removeItem(k),
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App apps={apps} />
  </StrictMode>,
)
