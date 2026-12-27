# 柔術計分板

巴西柔術比賽計分網站。使用 React、TypeScript、Vite、Tailwind CSS，沒有後端，資料只存在瀏覽器的 localStorage。

## 啟動

```sh
npm install
npm run dev       # 開發，http://localhost:5173
npm test          # 執行測試
npm run build     # 型別檢查，並產生可部署的 dist/
npm run preview   # 預覽 dist/，http://localhost:4173
```

## 部署

正式網址：<https://codeintern16.github.io/EZ-BJJ-sco/>

每次推送到 `main`，GitHub Actions 會執行測試與 build，全部通過才更新網站。
設定在 repo 根目錄的 `.github/workflows/deploy.yml`。

## 檔案結構

```text
scoweb/
├── index.html            網頁入口，載入 src/main.tsx
├── package.json          套件清單與 npm 指令
├── package-lock.json     鎖定套件版本
├── vite.config.ts        開發伺服器、打包與測試設定
├── tsconfig.json         TypeScript 檢查規則
├── public/favicon.svg    分頁圖示
├── src/
│   ├── main.tsx          程式起點
│   ├── styles.css        顏色、字型與共用樣式
│   ├── domain/           比賽規則
│   ├── store/            保存與分頁同步
│   └── ui/               畫面
├── dist/                 打包結果，自動產生
└── node_modules/         套件，自動產生
```

### `src/domain`：比賽規則

只做計算，不碰畫面也不碰儲存。

| 檔案 | 用途 |
| --- | --- |
| `match.ts` | 各動作的分數、比賽資料的格式，以及計分、撤銷、改名、計時等操作的處理（`reduceMatch`）。要改分數就改這裡的 `SCORE_RULES` |
| `timer.ts` | 計算已過時間與剩餘時間，並轉成 `4:59` 的格式 |

### `src/store`：保存與同步

| 檔案 | 用途 |
| --- | --- |
| `store.ts` | 整個網站的資料中心。畫面的操作都送到這裡，由它更新比賽、寫入 localStorage、通知畫面 |
| `storage.ts` | 定義存檔格式，讀取時檢查資料是否損毀，並在重新開啟頁面時還原計時 |
| `control.ts` | 確保同時只有一個分頁能操作，並處理「由這個分頁接手」 |
| `export.ts` | 產生並下載 JSON |

### `src/ui`：畫面

| 檔案 | 用途 |
| --- | --- |
| `App.tsx` | 決定顯示哪個畫面，另有選單、警告訊息，並每 0.1 秒檢查是否時間到 |
| `Referee.tsx` | 裁判介面：計時、姓名、計分、確認列、撤銷、結束比賽 |
| `Display.tsx` | 觀眾畫面與全螢幕 |
| `Records.tsx` | 比賽紀錄：查看、匯出、刪除 |
| `LogList.tsx` | 操作歷史清單，由裁判介面與紀錄頁共用 |
| `hooks.ts` | 讓畫面取得資料、更新時鐘、判斷目前網址 |
| `sound.ts` | 時間到的鈴聲 |

`*.test.ts` 與 `*.test.tsx` 是同名程式的測試，不會打包進網站。

## 運作邏輯

### 一次得分的流程

```text
裁判按「過腿 +3」
  → Referee.tsx 顯示確認列，此時還沒有寫入
裁判按「確認紀錄」
  → store.ts    接收操作
  → match.ts    在操作紀錄加上一筆
  → storage.ts  轉成存檔格式，由 store.ts 寫入 localStorage
  → 裁判畫面更新；其他視窗的觀眾畫面收到變更後跟著更新
```

### 分數

程式不另外存總分，而是每次從操作紀錄加總，所以分數與歷史不會不一致。
撤銷是把最近一筆得分、優勢或犯規標記為「已撤銷」，加總時略過，原紀錄仍保留。
系統不判定動作是否成立，犯規也不會自動替對手加分。

DQ（取消資格）由裁判按下並確認後才成立：停止計時、寫入歷史，並在結束比賽時預先帶入「對手勝、取消資格」，裁判仍可更改。
DQ 可以撤銷，撤銷後計時維持暫停，由裁判按「繼續」。犯規次數不會自動觸發 DQ。

比賽時間只能在開始前設定，可按 −1／+1 分鐘或手動輸入後套用。

### 計時

按下開始時記住 `performance.now()`，之後用「現在減去開始」算出經過時間。
`setInterval` 只負責更新畫面，就算延遲，時間也不會累積誤差。

### 重新整理

計時中每秒保存一次，每次操作與離開頁面時也會保存。重新開啟後：

- 中斷 10 秒內：補上離開的時間，繼續計時。
- 超過 10 秒：停在最後保存的時間並暫停，由裁判決定是否繼續。

### 畫面網址

| 網址 | 畫面 |
| --- | --- |
| `#/` | 裁判介面 |
| `#/display` | 觀眾畫面 |
| `#/records` | 比賽紀錄 |

### localStorage 內容

| 名稱 | 內容 |
| --- | --- |
| `bjj-scoreboard:current` | 進行中的比賽 |
| `bjj-scoreboard:records` | 已儲存的比賽紀錄 |
| 上述名稱加 `:corrupt-時間` | 無法讀取的舊資料備份，只在資料損毀時出現 |

## 限制

- 觀眾畫面只能與同一台電腦、同一個瀏覽器的裁判畫面同步。
- 裁判視窗被完全遮住或最小化時，鈴聲可能延後，但時間仍正確。
- 清除瀏覽器資料會刪除所有紀錄，重要比賽請匯出 JSON。
- iPhone 的 Safari 可能不提供網頁全螢幕，此時不會顯示全螢幕按鈕。
