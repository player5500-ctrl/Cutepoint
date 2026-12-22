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
