# GA4 與社群流量改善 V2.0｜實作紀錄

分支：`feature/ga-analytics-v2`（commit `41169db`，基於 main `c817a64`）。**尚未 push、尚未部署。**
後台入口：`/admin/analytics`。純函式與規則集中在 `src/lib/socialAnalytics.ts`（server／client／測試共用，零 import）。

## 1. 盤點發現（修正前）

| 問題 | 原因 | 修正 |
|---|---|---|
| 「近 7 天」實為 8 天 | GA4 用 `7daysAgo..today` | 改用台北日曆日：近 7 天 = 今天往前 6 天～今天（今天標示為進行中）；週報 = 最近 7 個完整日 |
| 分母為 0 時顯示 0% | `rate()` 回傳 0 | 回傳 `null`，畫面顯示「—」；真實 0 才顯示 0 |
| 只有事件次數、沒有人數 | 只查 `eventCount` | 同時查次數／不重複使用者／工作階段；轉換率用「工作階段」同口徑 |
| 試算事件看起來灌水 | `calculate_price` 每次規格改變（debounce）就送一次，屬設計；程式碼層面沒有找到重複觸發 | 報表並列次數與不重複試算人數；平均每人 > 5 次時出健康提醒 |
| 預覽網址被算進正式流量 | 篩選條件 `hostName CONTAINS "cutepoint"` 也會命中 `cutepoint-git-*.vercel.app` | 不改篩選條件（同一 GA 資源供多站共用），改在「數據檢查」列出非正式網域流量 |
| 自己的流量被計入 | 無內部流量標記 | `?internal=1` 會標記此瀏覽器為內部流量（`traffic_type=internal`）；**GA4 後台篩選器尚未啟用**，見待辦 |
| GA 失敗時可能顯示 0 | 無狀態區分 | API 回傳 `ok／stale／error／not_configured`；失敗用上次快取並標示更新時間，沒有快取就顯示失敗，不填 0 |
| FB／IG 來源分類太粗 | 只比對 source | `l.facebook.com`、`m.facebook.com`、`fb`、`l.instagram.com`、`ig` 等歸類；8 種來源分類，認不出的歸「其他」 |
| UTM 只有靜態範例 | — | 見 §2 發文助手與進階 UTM 產生器 |
| 貼文 CSV 每次覆蓋、第一列錯誤就整份失敗 | — | 見 §3 |

## 2. 發文助手（本次補充指令）

位置：後台第 2 區「FB、IG 成效比較」最上方。**貼上文案 → 系統自動完成**，使用者只要複製、發布。

- **辨識**：文案含 `EP05`／`第5集`／「鳥事四起」→ 活動 `bird_drama` 與集數；含公仔／寵物 → `pet_figure`；作品／展示 → `showcase`；優惠／限時 → `promo`；其他 → `general`（標示「未辨識」，不報錯、不阻擋）。
- **FB**：文案 + 換行 + `👉 立即試算公仔價格：<追蹤網址>`。範例（EP05）：
  `https://cutepoint.vercel.app/?utm_source=facebook&utm_medium=social&utm_campaign=bird_drama&utm_content=ep05_reel`
- **IG 文案**：不放網址（貼文內文網址無法點擊），只補一句「連結在個人檔案（bio）」；文案已有類似說法就不重複。
- **IG 限時動態**：`utm_source=instagram…utm_content=ep05_story`，貼到連結貼紙。
- **IG 個人檔案固定網址**：`utm_campaign=profile&utm_content=bio`，不歸因到單一集數；與文案無關，隨時可複製。
- **避免重複**：文案裡既有的本站網址（含舊 UTM）會先移除；若原本指向特定頁面（如 `/calculator?type=Q`），沿用該頁與非 UTM 參數；把已含網址的文案再貼一次，結果不變（有測試）。
- **認不出集數**：代號改用台北日期（`20261216_reel`），GA4 集數表出現「未辨識集數」列，而不是漏掉或顯示 0。
- 複製失敗（瀏覽器不給剪貼簿權限）→ 顯示可全選的文字框，不假裝成功。
- 文案只留在畫面記憶體，不送伺服器、不存 localStorage。
- 原本的 UTM 產生器保留，收進「進階：手動產生 UTM 網址」，預設收合。

## 3. 貼文 CSV 匯入

- 支援 `貼文成效` 與 `觸及率（含追蹤者）` 兩種格式，欄位依名稱辨識；UTF-8／UTF-16／Big5；引號與逗號、Tab、分號分隔。
- 去重：貼文以 `平台|貼文ID` 或 `平台|時間|格式` 辨識；快照以 `貼文@資料日期`。同日重匯入只補缺欄位，不重複計算；不同日期保留為新快照，統計取最新一份。
- 錯誤逐列回報（缺平台／壞日期／無數字／檔內重複），其餘列照常匯入。
- FB 指標 = 瀏覽者 ÷ 追蹤者；IG 指標 = 觸及人數 ÷ 追蹤者；兩者不直接比較，比率可超過 100%。
- 淨增粉數需要至少兩個資料日期，目前只有一個日期 → 顯示「—」。

## 4. 後台頁面（五區塊）

1. 經營摘要（5 張卡 + 與上期差異；更多指標／漏斗／來源分類收合）
2. FB、IG 成效比較（發文助手、CSV 匯入、平台比較）
3. 熱門貼文與短影音 + 《鳥事四起》集數成效（FB／IG 同集比較、試算、LINE、詢價）
4. 最佳發文時間（只用發布滿 7 天的貼文；樣本 < 3 標 `*`）
5. 建議行動（固定 3 項，規則產生、無付費 AI）+「產生上週週報」（可複製的 Markdown）

另有「數據檢查」：GA 狀態／時區／日期範圍、非正式網域、UTM 缺漏與寫法不一致、GA 與後端詢價單筆數對照、CSV 資料新舊。

## 5. 異動檔案

- 新增：`src/lib/socialAnalytics.ts`、`src/components/PostHelper.tsx`、`src/components/UtmBuilder.tsx`、`scripts/check-analytics.mjs`
- 改寫：`src/lib/ga4.ts`、`src/app/api/admin/analytics/cutepoint/route.ts`、`src/components/PostReach.tsx`、`src/app/admin/analytics/page.tsx`
- 小改：`src/app/calculator/page.tsx`（LINE 複製失敗時顯示手動複製框、增加「先看看相似作品」連結；價格與尺寸未動）、`src/components/GoogleAnalytics.tsx`（內部流量標記）、`package.json`（+`check:analytics`）
- 沒有新增套件、沒有改價格或商業規則、Threads 未做。

## 6. 驗證（實際執行過的才寫 PASS）

| 項目 | 結果 |
|---|---|
| `npx tsc --noEmit` | PASS（雲端副本） |
| `npx eslint src scripts/check-analytics.mjs` | PASS，無錯誤無警告 |
| `npx next build` | PASS（雲端副本，所有路由產出） |
| `npm run check:analytics` | PASS 32 項（日期／比率／來源分類／集數／UTM／發文助手／GA 組裝／健康檢查／CSV 解析與去重）；在使用者資料夾內以 Node 22.24 再跑一次 PASS |
| 用真實 `週報/` 兩份 CSV 匯入 | PASS：FB 18 則、IG 17 則，兩份合併不重複；追蹤者 FB 144／IG 83 |
| 連線 GA4 實際取數 | **未執行**（沙箱沒有服務帳號金鑰） |
| 瀏覽器實際操作、手機版版面 | **未執行**（沒有可執行的 App） |

2026/12/16 截圖數字（使用者 16、瀏覽 126、試算 40、LINE 2…）只作稽核參考，**沒有寫死在程式或測試**。

## 7. 待驗收（不可視為通過）

1. 部署到 Vercel 預覽後，登入 `/admin/analytics`，確認：狀態列顯示「資料正常」、統計日期為台北日曆日、近 7 天 = 7 天。
2. 發文助手：貼 EP05 文案 → 三個按鈕複製內容與 §2 範例一致；手機（iOS Safari／Android Chrome）按鈕可點、複製成功、預覽可展開。
3. GA4 歸因：用 FB／IG 追蹤網址各開一次（手機），在 GA4 即時報表確認來源／媒介／活動／內容；DebugView 確認 `calculate_price`、`click_line` 只觸發預期次數。
4. 與 GA4 後台同期間比對：使用者、瀏覽、試算、LINE、詢價（以當日實際數字為準，不拿舊截圖比）。
5. 後端詢價單筆數 vs GA `submit_inquiry`。
6. GA4 內部流量篩選器：先在「測試」狀態驗證 `traffic_type=internal` 有被標記，再啟用（啟用後不可回溯）。

## 8. 未解事項與需要決策

- **詢價表單其實沒有上傳檔案**：`/inquiry` 只把檔名送出，沒有上傳端點，但成功頁寫「檢查你上傳的檔案」。要不要做上傳涉及儲存空間、個資、費用，未擅自更動。
- 既有排程「萌點社群流量週報」（週一 09:00，用 Chrome 讀 GA4／Meta）未更動；後台已能產生週報，是否改用，請決定。
- `12_GA_Analytics_Dashboard`（三站總覽，Next 15，無 git）未修改，已知有「近 7 天 = 8 天」同一問題；本次實作在 03 的 Cutepoint。
- Threads 暫緩。

## 9. 部署步驟（由使用者在自己的終端機執行）

```
cd "D:\cowork files\projects\03_萌點3D列印官網\Cutepoint"
git push origin feature/ga-analytics-v2     # 先看 Vercel 預覽，完成 §7 驗收後再合併 main
```

工作樹仍有不屬於本次的 `src/app/printing-notes/page.tsx` 修改與 `src/app/calculator/page.tsx.bak-20261113`，未納入 commit。
