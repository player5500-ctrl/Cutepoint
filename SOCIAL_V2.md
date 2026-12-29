# 社群分析中心 V2.0 操作說明

## 部署前設定（一次）
Vercel → Storage → 建立 **Private** Blob store → 連到本專案：Custom prefix `PRIVATE_BLOB`、勾選「Add a read-write token env var」。`ADMIN_PASSWORD` 必須已設定。

## 每週操作
1. 用原本那台瀏覽器開一次 `/admin/analytics`（舊的貼文資料會自動上傳伺服器，看到「已存到伺服器」即完成）。
2. 「FB／IG 短影音」→ 選 CSV → 看預覽 → 確認匯入。
3. 「鳥事四起」→ 發文助手複製文案與網址；建立集數紀錄。
4. 「數據檢查與改善」→ 看建議、產生週報、下載備份。

## CSV 可辨識欄位
發文時間（必填）、平台、格式、瀏覽量、觸及人數、瀏覽者、追蹤者、互動、分享、按讚、留言、收藏、新增追蹤者、前段觀看留存、平均觀看時間、平均觀看百分比、完播率、影片長度、統計時點（24h／72h／7d）。其他欄名可在預覽畫面手動對應。

## 資料位置（private store）
`social/store.json`（目前資料）、`social/backup/日期.json`（每天第一次寫入前）、`social/raw/`（原始 CSV）、`inquiries.json`（詢價單）。

## 詢價資料搬移
部署後第一次讀取詢價單會自動複製到 private store。到後台確認筆數相符後，**手動**刪除舊 public store 的 `inquiries.json`。刪除前個資仍可從外部讀取。

## 已知限制
- FB／IG 數據靠 CSV 匯入，不接付費 API。
- 淨增粉數需兩個不同日期的追蹤者數。
- 24h／72h／7d 只用有對應日期或標示的快照，不推算。

## 週報 CSV 自動上傳

專用金鑰 `SOCIAL_UPLOAD_TOKEN` 只能匯入貼文 CSV，不能讀取或修改其他後台資料。

### 一次性設定（PowerShell）
1. 產生金鑰並存在本機（同時複製到剪貼簿，不顯示在畫面）：
```
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $t = [BitConverter]::ToString($b).Replace('-',''); Set-Content "$HOME\.cutepoint-upload-token" $t -NoNewline; Set-Clipboard $t
```
2. Vercel → 專案 → Settings → Environment Variables：新增 `SOCIAL_UPLOAD_TOKEN`（貼上，勾 Production），部署本次程式。
3. 手動測一次：`node scripts/upload-weekly.mjs`
4. 建立排程（每天 10:30，配合 09:40 的社群日報；當時電腦沒開，開機後補跑）：
```
$s = "D:\cowork files\projects\03_萌點3D列印官網\Cutepoint\scripts\upload-weekly.mjs"
Register-ScheduledTask -TaskName "Cutepoint週報上傳" -Action (New-ScheduledTaskAction -Execute "node.exe" -Argument "`"$s`"") -Trigger (New-ScheduledTaskTrigger -Daily -At 10:30) -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable)
```
結果記在 `週報/上傳紀錄.log`。日報（每天 09:40）或週報沒產出新檔時，會重傳舊檔（不重複計算），超過一週會加註提醒。

停用：刪除 Vercel 的 `SOCIAL_UPLOAD_TOKEN` 並 Redeploy。

## 短影音 24H／72H 成效追蹤

### 一次性設定
1. Meta for Developers 建立「商業」類型應用程式（免費），用 Graph API Explorer 授權萌點粉專，權限：`pages_show_list`、`pages_read_engagement`、`read_insights`、`instagram_basic`、`instagram_manage_insights`。
2. 換成長效權杖後取得**粉專存取權杖**（Access Token Debugger 確認到期日為「永不」）。
3. Vercel 環境變數新增 `META_PAGE_ACCESS_TOKEN`（勾 Sensitive；舊名 `META_PAGE_TOKEN` 仍可用），另可設 `META_PAGE_ID`、`META_IG_USER_ID`（純數字；沒設會自動查），**設定後要重新部署才生效**。權杖不要放進程式、對話或截圖。
4. 後台「24H／72H 追蹤」按「立即同步」，確認 FB、IG 影片都有出現。
5. Windows 排程（每小時；沒有到期快照就直接結束，不呼叫 Meta、不寫儲存）：
```
$s = "D:\cowork files\projects\03_萌點3D列印官網\Cutepoint\scripts\sync-reels.mjs"
Register-ScheduledTask -Force -TaskName "Cutepoint短影音快照" -Action (New-ScheduledTaskAction -Execute "node.exe" -Argument "`"$s`"") -Trigger (New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(10) -RepetitionInterval (New-TimeSpan -Hours 1)) -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable)
```
紀錄在 `週報/同步紀錄.log`。

### 規則與限制
- 2026-12-28 起每天抓一次：滿 24 小時／72 小時／7 天後第一次抓到的數字就是該時點快照，並標示實際是發布後第幾小時（24H 快照實際約 24～48 小時）；超過 36 小時沒抓到就不補。
- 快照寫入後不覆蓋；人工更正保留前後值與原因。
- FB 完播率取自留存曲線最後一點；IG 完播率與單支新增追蹤 Meta 不提供，留空（可手動填）。FB 前3秒留存未串接。
- FB 觸及：Meta 於 2026-06-15 停用 `post_impressions_unique`；替代指標 `post_total_media_view_unique` 在 `video_insights` 實測回 500（2026-12-28），所以 FB 觸及留空。「測試連線」會另外測貼文層級是否可用。
- FB 留言／分享：Meta 只列出不是 0 的項目；有回傳該欄位但沒列出視為 0，整個欄位沒回傳才留空。
- 「不追蹤這支」：Meta 沒有數據的影片（例如非一般短影音）可設為不追蹤——不再查詢、不顯示失敗、不進排行與週摘要；資料保留，可按「恢復追蹤」。
- 同步遇到 Meta 限流（#4／429）就停止這一輪，剩下的下次再抓。
- 某支影片 Meta 沒回播放量時不填 0，卡片上會列出 Meta 實際回傳了哪些指標。
- 「測試連線」只讀不寫：顯示 FB／IG 是否連得上、權杖到期日、缺少的權限、Meta 實際提供的指標。權杖失效時頁面上方會出現紅色提醒。
- 清單各平台只取最近 50 則。
- 資料在 private store `social/reels.json`，每天首次寫入前備份到 `social/backup/`；Preview 使用 `social/preview/`。
- 還原：把備份檔覆蓋回 `social/reels.json`。功能下架：刪除 `META_PAGE_ACCESS_TOKEN` 與 Windows 排程。

## 2026-12-28 簡易操作與數據品質（V2.0）
- 系列：鳥事四起／鳥有歪理（原「鳥生涼言」，舊資料自動相容、不改寫）／3D商品影片／未分類。人工選的分類，同步與匯入都不覆蓋。
- UTM：`bird_drama`、`bird_logic`、`pet_figure`、`bio`。舊網址（含 `profile`）照常統計。
- 快照品質：目標後 2 小時內＝標準、2～6 小時＝延遲、超過 6 小時＝僅供參考、超過 36 小時＝缺失。排行預設只列標準，可勾「含延遲／僅供參考」。每天抓一次時多數不會是標準；要提高可把 Windows 排程改每小時一次。
- 同步：只抓到期與 9 天內的影片（每次最多 30 支）；FB、IG 分開記錄；限流後退避 1／2／4／8 小時；同步中再按會顯示「正在進行中」。
- API 與 CSV 以平台＋貼文 ID／網址配對，只算一次；只有時間相近者標「待確認」、不計入。匯入 CSV 請保留「貼文編號」或「永久連結」欄。
- 檢查：`npm run check:analytics`。

## 2026-12-28 統計口徑
- 預設「最近 7 個完整日」（不含今天），與前 7 個完整日比較。
- 經營指標只算正式網域 cutepoint.vercel.app，且排除 /admin；GA4 原始資料不動。
- 正式詢價＝後端詢價單（含未刪除的測試單）；GA4 詢價事件另列參考。
- 快照改為 24H／72H／7 天。
- 分類（鳥生涼言／鳥事四起／3D商品影片／未分類）由文案自動判斷，Reels 卡片「分類」可改。

## 社群商機（V2.1，2026-12-28）
後台「社群商機」分頁：FB／IG 留言＋手動新增詢問。只看不回，回覆請按「開啟原始貼文」。

**一次性授權**（缺權限時畫面顯示「未取得」，不會顯示 0）
1. Meta Graph API Explorer 選原應用程式，保留原權限，加上 `pages_read_user_content`、`instagram_manage_comments`，產生權杖。
2. 用戶權杖延長為長期權杖 → `me/accounts` 取**粉專權杖** → 偵錯確認類型 Page。
3. 更新 Vercel `META_PAGE_ACCESS_TOKEN` → 重新部署 → 後台「手動同步」。

**日常**：打開分頁，先處理「待確認／待回覆」；回完把狀態改「已回覆」。分類與狀態改過後，同步不會覆蓋。

**同步**：`sync-reels.mjs` 先抓影片快照、再抓留言（每天 12:00）。每次讀 FB 貼文、FB Reels、IG 各一頁（25 篇、各 50 則），並多讀一頁舊貼文直到補完。不用 Webhooks（需應用程式上線、進階存取權、商家驗證）。

**資料**：存 private Blob `social/leads.json`（另留上一版 `leads.prev.json`）。不存留言者姓名，只存帳號 ID 雜湊。「刪除這筆資料」後不會再抓回；原平台刪掉的留言不會自動同步刪除，需在後台手動刪。

## 2026-12-29 數據問題修正（與上文衝突時以本節為準）
- **FB 發布時間**：`created_time` 是上傳時間，排程影片會差數小時到數天。改讀 `status.publishing_phase`（`publish_status`、`publish_time`）。讀不到就沿用舊值，且不做時間配對。
- **排程中／草稿**：不建立紀錄，公開後才開始記（使用者 2026-12-29 決定）。先前誤記、且從沒有播放的，同步時自動移除；有過播放的不刪。
- 發布時間更正時，既有快照依實際擷取時間重新歸位；對不上時點的移到「更正紀錄」，數字不刪。
- **播放量 0 卻有觀看時間**：不再鎖成快照，下次重試。
- **CSV 配對**：沒有貼文 ID 時，用同平台＋公開時間配對（先同一分鐘，再 ±2 分鐘，且雙方都唯一）；其餘仍「待確認」。
- **集數**：同一文案的 FB／IG 其中一邊有集數，另一邊自動帶入。
- **缺失**：追蹤啟用前就過期的時點不列入；過期的不回填。
- **GA4 缺日**：已過處理期且之後有資料 → 改為一般說明，不算警告。
- **每小時排程**：沒有到期快照且 20 小時內同步過就跳過；留言只在有實際同步時一起抓。
## YouTube（2026-12-29）
設定步驟、環境變數與驗收見 `docs/YOUTUBE.md`。
- 分頁「24H／72H／7天」最上方連接頻道；「平台成效」與追蹤頁可切換 全部／Facebook／Instagram／YouTube；「影片系列分析」有跨平台作品對照。
- FB／IG 的資料檔、同步與規則沒有變動；YouTube 用獨立檔案與獨立同步鎖。
- `sync-reels.mjs` 最後會呼叫 `/api/admin/youtube/sync`；沒連接或沒到期會直接略過，不用另建排程。
