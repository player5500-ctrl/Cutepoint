# YouTube 整合：設定與驗收

## 一、Google Cloud 設定（一次性，免費）
Google 主控台的選單名稱可能略有出入。
1. 開 https://console.cloud.google.com ，選現有專案或新建一個。
2. 「API 和服務 → 程式庫」啟用兩個：**YouTube Data API v3**、**YouTube Analytics API**。
3. 「Google 驗證平台（OAuth 同意畫面）」：使用者類型選**外部**，填應用程式名稱與聯絡信箱。
4. 「資料存取（範圍）」加入兩個唯讀範圍：
   - `https://www.googleapis.com/auth/youtube.readonly`
   - `https://www.googleapis.com/auth/yt-analytics.readonly`
5. 「目標對象」按**發布應用程式**，狀態改成「實際運作中」。停在「測試」的話，授權 7 天就會過期。
   「發布應用程式」要先在「品牌」頁填好首頁、隱私權政策連結與授權網域，否則按鈕不能按；還沒有隱私權政策頁時，先在「測試使用者」加入頻道帳號（每 7 天要重新授權一次）。
   自己使用（100 人以內）可以不送審；授權時會出現「Google 尚未驗證這個應用程式」，按「進階 → 繼續」。
6. 「用戶端 → 建立 OAuth 用戶端」：類型選**網頁應用程式**，「已授權的重新導向 URI」填（必須一字不差）：
   `https://cutepoint.vercel.app/api/admin/youtube/callback`
7. 記下用戶端 ID 與用戶端密鑰，只貼到 Vercel，不要放進對話、截圖或 GitHub。

## 二、環境變數（Vercel → Production，勾 Sensitive）
| 名稱 | 內容 |
|---|---|
| `YOUTUBE_CLIENT_ID` | OAuth 用戶端 ID |
| `YOUTUBE_CLIENT_SECRET` | OAuth 用戶端密鑰 |
| `YOUTUBE_TOKEN_KEY` | 加密授權用的隨機字串，至少 32 字元 |

產生 `YOUTUBE_TOKEN_KEY`：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
換掉這個值，已存的授權就解不開，需要重新授權（影片數據保留）。
沿用既有的 `ADMIN_PASSWORD`、`PRIVATE_BLOB_READ_WRITE_TOKEN`、`SOCIAL_UPLOAD_TOKEN`，不用新增。設定後要重新部署。

## 三、連接與驗收
1. 後台「24H／72H／7天」→「連接 YouTube 頻道」→ 選擁有頻道的帳號，兩項權限都勾。
2. 回到後台看到頻道名稱 → 按「立即同步」。
3. 拿一支影片跟 YouTube 工作室核對觀看次數、有效觀看次數、平均觀看百分比。

## 四、規則
- **兩種數字**：「即時累計」來自 Data API；「分析指標／日報」來自 Analytics API，晚約 48～72 小時、以太平洋日期整日計算。分開顯示。
- **24／72 小時**：即時累計在滿時點後 36 小時內抓一次，記錄實際時間與差距，之後不覆蓋，錯過就列缺失。日報另列，未更新顯示「等待更新」，近 30 天的影片會自動補查。
- **暫無資料**：API 沒回傳就顯示暫無資料，不填 0。
- **Shorts**：只採用 YouTube 回傳的內容類型，沒回傳就是「類型未知」，不用片長猜。
- **不計算**：依 YouTube 政策不產生衍生指標或評分，所以 YouTube 沒有分享率、成長率、排名，也不和 FB／IG 合計。
- **作品 ID**：`bird_drama-EP12`、`bird_logic-B01`。人工選擇優先於自動建議。
- **配額**：每 50 支影片 1 點；一般一次同步約 10～35 次呼叫。配額用完就等到太平洋午夜。
- **上限**：首次最多讀 500 支；累計分析最多 200 支。

## 五、資料保存（YouTube Developer Policies III.D、III.E）
- 授權每次同步都會確認。連續 30 天無法確認，自動刪除 YouTube 數據。
- 「解除連接」會撤銷授權並立即刪除影片數據、上一版備份與 YouTube 的作品對照。
- YouTube 查不到的影片，隔次確認後移除。標題、縮圖每次同步更新。
- 檔案：private Blob `social/youtube-auth.json`（AES-256-GCM 加密）、`social/youtube.json`、`social/youtube.prev.json`、`social/works.json`。

## 六、檢查與移除
- 檢查：`npm run check:analytics`。
- 移除功能：先按「解除連接」，再刪除三個 `YOUTUBE_` 變數並重新部署。FB／IG 不受影響。
