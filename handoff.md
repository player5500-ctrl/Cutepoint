# handoff｜Cutepoint 官網

## Current Task
解決 `/admin/analytics`「數據檢查」的提醒（2026-12-29）。

## Status
`2885205` 已上線並驗收（見 Validation）；第二版「未公開不建立紀錄」已 push main（`3468e2c`），正式站未驗收；第三版「最佳發文時間獨立顯示」已改好、檢查通過，**未 commit、未部署**。

## Completed
- FB 發布時間改讀 `status.publishing_phase`；排程中／草稿不列入；快照自動重新歸位並留紀錄
- 播放量 0 卻有觀看時間不再鎖成快照
- CSV 依公開時間配對、FB／IG 同文案帶入集數
- 追蹤啟用前的缺失不列；GA4 缺日判斷；同步 API 可每小時呼叫（無到期就跳過）

## Remaining
1. 使用者 commit／push main 部署第三版
2. Windows 排程改每小時（**部署後**再改）
3. 後台按「立即同步」並驗收

## Key Decisions / Reasons
- 時間配對只用已確認公開時間的影片，且雙方唯一：避免誤配（FB 舊的 created_time 不可信）
- 過期快照不回填：沿用既有規則
- 沒寫集數的影片不猜集數
- 「最佳發文時間」固定獨立顯示、不收合；FB／IG 各列一個最佳時段（指標定義不同）
- 未公開（排程／草稿）不建立紀錄，公開後才記（使用者 2026-12-29 決定）

## Important Modified Files
`src/lib/{reels,metaReels,unified,socialAnalytics}.ts`、`src/app/api/admin/reels/{route,sync/route}.ts`、`src/app/admin/analytics/page.tsx`、`src/components/{ReelTracker,Unified,Leads}.tsx`、`scripts/{sync-reels,check-analytics,check-reels,check-unified}.mjs`、`SOCIAL_V2.md`

## Validation / Test Evidence
- `npm run check:analytics` PASS；`tsc --noEmit`、`eslint src scripts`、`next build` PASS（Linux 副本）
- 用真實週報 CSV 模擬：IG 短影音 19/19 配對（影片時間由 CSV 推得，非 Meta 實測）
- 正式站 12/29 09:09：公開時間 10/10 支；待配對 29→4、缺失 21→1、未分類 12→4、缺集數 13→11；GA4 缺日已改為說明；24H 標準快照新增 2 個
- **未執行**：第二版在正式站的結果

- 2026-12-29 於 Meta Business Suite「已排定發佈」確認：「新年新希望」（1714353460391582）排定 1/1 11:00，尚未公開

## Current Problems
- FB 12/24 15:09 無文案影片，Meta 不回傳播放量（12/28 17:03 同步失敗 1 支）；疑似多媒體貼文內的影片，未證實
- `taro-six-lime.vercel.app` 送資料到同一個 GA4 資源；不在本專案，已排除於指標外
- `週報/同步紀錄.log` 不存在：截至 12/29 08:34 看不到短影音排程執行過的紀錄

## Risks / Blockers
- 第二版只在 FB 清單讀取成功時移除「不在清單且從沒有播放」的紀錄

## Next Step
部署第三版 → 「FB／IG 成效」分頁看得到「最佳發文時間」→ 立即同步 → 確認「新年新希望」紀錄消失；1/1 11:00 公開後會重新出現。

## Pitfalls / Do Not Repeat
- 排程中的 FB 影片不在 `video_reels` 清單，但可能留有舊紀錄；光看清單的 status 清不掉
- 不要把 FB `video_reels.created_time` 當公開時間
- 不要在部署前把排程改每小時（舊版每次都會呼叫 Meta 並寫儲存）
- 工作檔是 CRLF、git 是 LF；在 Linux 看 diff 要加 `-c core.autocrlf=true`
- 不要 commit `src/app/calculator/page.tsx.bak-20261113`

## Git
branch `feature/ga-analytics-v2`，基準 `a0bb79f`（origin/main 相同）
