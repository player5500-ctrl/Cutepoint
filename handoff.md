# handoff｜Cutepoint 官網

## Current Task（2026-12-31）：AI 市調室「自我質疑、反向驗證及評分合理性審查」
- **Status**：程式完成，已 commit 到 `feature/market-audit`；**未上線**，正式站仍是 `1a75aaa`。分支已 push、Preview 主要流程驗收通過
- **Completed**：
  - 誤判原因：①B06 劇本走「社群文案市調」時套用貼文規則（`沒有情緒，像公告`、`沒有任何具體數字`、行動引導、轉傳對象）②數字只認 `\d`，不認「五年前」③情緒、情境、反轉各是一串固定關鍵字，沒命中就扣分（沒寫 bad 的規則也會默默少給分）④毒舌沒抓到缺點時改拿最低分項目回答⑤人物分數有 ±6 分是編號雜湊的隨機值
  - 新增審查核心 `src/lib/marketAudit.ts`（文字判讀、八道審查、五種裁決、計分、ChatGPT 批評再核對、共用原則文字），所有相關功能都從這裡取裁決
  - 新模型 B1.0（鳥有歪理八項）、V2.0、C2.0、P2.0；舊模型只留給舊紀錄顯示
  - 重測新增反向驗證（`retest()`，存在新版的 `result.retest`）；結果頁新增預設收合的「AI 自我審查結果」；Excel 多「AI自我審查」「修改前後反向驗證」兩張表，PDF 同步
- **Remaining**：使用者決定是否 `git push origin HEAD:main` → 上線後唯讀驗收正式站
- **Key Decisions / Reasons**：
  - 有可觀察證據才扣分；沒命中關鍵字＝資料不足，不是缺點。資料不足會降低涵蓋率，不會拉高或拉低分數
  - 量尺維持 46～86，沒有加分；代價是沒有缺點的劇本分數很接近（B06 與測試案例 B 都是 86.6），規則分不能拿來排誰比較好笑
  - 新結果不再同時計算 V1.x（規格要求只顯示審查後的分數）；成效驗證裡新舊模型各驗各的
  - B05「凡事要往好處想。」不再被建議刪掉（那是歪理的前提，審查沒有成立）
  - 新增 `keep`（保留原版）決策：沒有成立的問題就不顯示「小幅修改」
- **Important Modified Files**：新增 `src/lib/marketAudit.ts`；修改 `src/lib/{market,marketVerify}.ts`、`src/app/api/admin/market/route.ts`、`src/components/{MarketReport,MarketImprove,MarketVerify,MarketRoom}.tsx`、`src/components/marketPrint.ts`、`scripts/check-market.mjs`、`docs/AI市調室.md`
- **Validation**（雲端 Linux 複本、隔離假資料）：`tsc --noEmit`、`npm run lint`、`npm run build`、`npm run check:analytics` PASS（check-market 50 項，含 A～H）；Chromium 桌機 1280／手機 390 實際操作 28/28；舊紀錄檔案在新增、查看後雜湊不變
- **Preview 驗收（12/31 17:52–17:56，Chrome，`27474f9`，資料在 `market/preview/`）**：B06 貼在文案市調→自動改 B1.0、86.6、零建議；B06「5年前」＋貼文→86.8／85.7；改差重測→「原版較佳」86.6→80.6；商品 75.9（只扣沒寫交期）；價格 990/4980→差異有限；五筆歷史盲測分數不變。留有 5 筆「預覽驗收…」測試紀錄
- **AB 比較修正（12/31，`fbd9134`，Preview 複驗通過：兩版順序對調，傾向仍是同一份劇本）**：資料不足時仍不宣布贏家，但列出各版審查成立的問題與「初步傾向」（分數領先 3 分以上、成立的問題也最少才給；價格比較不給）。`Compare.lean／issues` 為選填欄位，舊紀錄不受影響。驗證：tsc、lint、build、check-market 51 項 PASS；Chromium 桌機／手機通過（假資料）
- **測試有改動**：舊測試中驗證 V1.2／C1.1 舊扣分行為的斷言已改成新規則（不是原封不動通過）
- **未執行**：正式站、正式資料、真的把指令貼到 ChatGPT（用模擬回覆）、實體手機、Preview 上的 Excel／PDF 匯出
- **Current Problems / Risks**：文字判讀是線索規則，不是語言模型，冷門哏多半會得到「資料不足」；舊的 ChatGPT 指令回覆沒有 `audit`，會被拒收
- **Next Step**：同 Remaining；Cowork 環境不能 git push，要由使用者在自己電腦執行
- **Pitfalls / Do Not Repeat**：不要用「沒有出現某個詞」當扣分依據；新增規則時一定要寫 `proof`（證據）才可能成立；新增評分項目改 `dimsOf(model)`，不要直接用 `DIMS.video`（鳥有歪理是另一組）
- **Git**：分支 `feature/market-audit`（基準 `1a75aaa` = origin/main）；回復點 `backup/before-market-audit-20261231`

---
# 前一任務（2026-12-31）：社群商機列出「讀不到留言」的貼文連結
- **Status**：**已上線**（origin/main=`1a75aaa`，16:52 確認正式站 JS 已含新功能）。**待使用者**：按「手動同步」後展開清單比對原貼文（畫面與真實 Meta 資料未驗，原因未查明）
- **正式資料結果（12/31 16:52 同步後，唯讀查看）**：清單 4 項＝2 支（EP05 複製十個自己、叮叮噹聖誕節）×貼文／Reels，各 1 則留言；IG 無。同 2 支在留言清單各已有 1 則（12/21、12/18），推測就是同一則、非漏接，**待使用者開原貼文確認**；Meta 回空清單的原因未查明
- **補驗（16:55，雲端副本）**：tsc、eslint src、next build、check:analytics PASS；Chromium 桌機／手機以假資料確認清單可展開、連結開新分頁、無橫向捲動。真實 Meta 資料未驗。下方舊紀錄的「未執行」三項以本行為準
- **Completed**：同步時記下「Meta 回報有留言、清單為空」的貼文（`SourceState.hiddenPosts`），後台同步狀態下方可展開看連結（標 Reels／貼文、文案前段、留言數）
- **Important Modified Files**：`src/lib/leads.ts`、`src/lib/metaReels.ts`、`src/app/api/admin/leads/sync/route.ts`、`src/components/Leads.tsx`
- **Validation**：`tsc --noEmit` PASS；`check-leads` 5 項、`check-reels` 17 項 PASS；hiddenPosts 解析以一次性腳本檢查 PASS。**未執行／未完成**：eslint（150 秒逾時）、next build、瀏覽器畫面、真實 Meta 資料
- **Remaining / Next Step**：部署後按「手動同步」→ 展開清單比對原貼文（實際原因仍未查明）
- **Pitfalls**：清單只涵蓋各來源最新一頁（25 篇），同一支影片可能在「貼文」「Reels」各列一次

# 前一任務（2026-12-31）：AI 市調室「抽樣方式（一般／精準）＋劇本與社群貼文分開評分」
- **Status**：**完成並上線**（12/31，origin/main = `19ce25c`）。正式站唯讀驗收通過（含版本比較空白 V1.2 列的修正：B05 V2/V3 只剩 V1.1、V1.0）
- **追加（16:30，已上線並驗收）**：社群文案卡「尚未提供」加「貼上我的文案」按鈕（開重測表單並跳到社群貼文欄）；價格市調售價欄加用法說明與範例。改 `MarketReport.tsx`、`MarketRoom.tsx`。驗證：tsc、lint、build、check:analytics PASS，Chromium 桌機／手機新按鈕與說明通過、抽樣分欄 77/77。Preview 未另驗。已 push（origin/main=`8a601af`）。正式站唯讀驗收（16:40，Chrome）：價格市調說明與範例顯示、短影音 B01 的「貼上我的文案」開重測表單且社群貼文欄取得焦點（欄位在畫面底部邊緣），未送出、未寫入資料。
- **Completed**：
  - 表單「受眾與抽樣方式」區塊：一般市調／精準市調單選、目標受眾、符合任一項／符合全部、勾選後即時顯示原庫符合人數、一鍵改用另一種方式（保留已填內容）
  - 精準抽樣 `expandPersonas()`：保留原庫符合者，用固定種子生成符合條件的合成人物補到 1,000；獨立編號 `PX-…`、去重、欄位合理性檢查；不足時回報缺口與原因、不放寬條件；原庫唯讀
  - 短影音新增「社群貼文（選填）」欄；劇本用 V1.2、貼文用 C1.1 各自評分；結果頁「劇本預測」「社群文案」兩張卡，各有建議與「一鍵產生改善版本」；沒有貼文時可「依劇本產生貼文草稿」
  - ChatGPT 指令與貼回欄位分成劇本、貼文兩組，testKey 含作品與版本，錯欄、錯版、錯作品都拒收
  - 歷史清單、版本比較、成效驗證、預測鎖定、Excel、PDF 都分欄顯示；報告列出抽樣方式、原庫／擴充人數、種子、生成器、抽樣識別碼與聲明
- **Remaining**：無必要工作。未測：正式站實跑市調（會寫入資料）、正式站 Excel／PDF 匯出、實體手機、真的貼到 ChatGPT
- **Key Decisions / Reasons**：
  - 不做資料遷移：全部用既有 JSON 的選填欄位（`input.sampling／match`、`variant.post`、`result.sample`、`result.part:"post"`、`row.post`、`prediction.post`）；舊紀錄沒有這些欄位時照原樣顯示，抽樣方式顯示「未知」
  - 貼文結果是同一個版本裡另一筆 `part:"post"` 的結果，不併入主分數；`mainResult()` 與比較都會略過它
  - V1.2 九項權重與 V1.1 相同，只改兩項的名稱與規則（內容轉傳潛力、角色／系列期待感）；評分前先把口號句拿掉（`Ctx.core`），所以加不加「記得按讚追蹤分享」分數一樣
  - 舊模型（V1.1／V1.0／C1.0）保留原規則 `RULES`，舊紀錄不重算；新舊程式 41 組舊模型分數相同
  - 精準市調一定是 1,000 人、一定要先選目標受眾；毒舌審查的 100 位不擴充
  - 只填貼文、沒有劇本的短影音市調，自動改走社群文案流程（不然劇本卡會是空的）
  - 劇本欄混入 hashtag／貼文語句只提醒、不自動拆（自動拆會改到使用者的內容）
  - `fingerprintText` 改 rules:4，同內容重跑會建立新結果
- **Important Modified Files**：`src/lib/{personas,market,marketVerify}.ts`、`src/app/api/admin/market/route.ts`、`src/components/{MarketRoom,MarketReport,MarketImprove,MarketHistory,MarketVerify,MarketSettings}.tsx`、`src/components/marketPrint.ts`、`scripts/check-market.mjs`、`docs/AI市調室.md`
- **Validation**（雲端 Linux 複本，隔離假資料）：
  - `node --experimental-strip-types scripts/check-market.mjs` 36 項、`npm run check:analytics`、`npx tsc --noEmit`、`npm run lint`、`npm run build` 全部 PASS
  - 固定測試庫 1,000 位、137 位養鳥：一般 137（目標 1,000）、快速 100、精準 1,000＝原庫 137＋擴充 863，全部符合；原庫仍 1,000 位、內容雜湊不變（`99f583dad5a5b4fe`）
  - 實際人物庫（養鳥 98 位）：精準＝98＋902；養鳥＋短影音（任一項）＝629＋371
  - B05 劇本搭配「無貼文／貼文A／貼文B」：劇本九項、總分 76.5（V1.2）、建議、樣本編號完全相同；貼文A C1.1 64.5、貼文B 76.3；固定貼文換劇本，貼文結果相同
  - 加上「記得按讚追蹤分享」：3 個劇本 × 2 個系列，轉傳與期待感兩項都沒有變高
  - Chromium 桌機 1280／手機 390：抽樣與分欄流程 77/77、改稿流程 79/79、樣本流程 42/42、單一版本 44/44、A/B 另存 18/18、手機影片補測 8/8
- **Preview 驗收（12/31，Chrome，`2d92dd8`，資料在 `market/preview/`）**：
  - 表單預設一般市調；B05 劇本自動選養鳥＋短影音，符合 629 位；加貼文不改變受眾
  - 一般＋雙欄：劇本 V1.2 76.3、貼文 C1.1 63.8（和本機同條件計算相同）；只改貼文重測 → 劇本 76.3 持平、貼文 63.8 → 75.9
  - 劇本、貼文各一份 ChatGPT 指令，互不含對方內容；貼文結果貼進劇本欄 → 劇本結果不變；貼進貼文欄 → 「社群文案｜ChatGPT 68.7」，劇本仍是規則模擬 76.3（回覆是手寫的模擬 JSON）
  - 精準＋養鳥：原庫 98＋擴充 902＝1,000；條件衝突（養鳥＋非寵物飼主、符合全部）顯示缺 1,000 位與原因、開始鈕停用
  - 無貼文 → 「尚未提供，可選填」→ 依劇本產生貼文草稿 → 套用後劇本分數不變、貼文 74.2、比較區顯示改稿來源與「只改社群貼文」
  - 歷史清單顯示「貼文另計」；重開紀錄結果相同；舊的歷史劇本紀錄（V1.0）可開
  - 手機寬度（頁面內 386px 框架）：表單與結果頁無橫向溢出，抽樣選項與兩張卡上下排列
  - 沒測：Excel／PDF 匯出（要下載檔案）、成效驗證關聯、實體手機
- **正式站唯讀驗收（12/31，Chrome，未送出、未寫入）**：
  - 新表單有社群貼文欄與「受眾與抽樣方式」；貼 B05 劇本選精準市調 → 原庫 629＋生成 371＝1,000（沒按開始）
  - 既有 B05（V3）照舊：V1.1 74.1、抽樣設定「未知」、社群文案「尚未提供」
  - 「一鍵產生改善版本」（含上一任務 `b661f18` 的驗收）：B05 沒有安全改法 → 明講、套用鈕停用、可改用 ChatGPT；已取消，沒有建立版本
  - 沒測：正式站實跑市調（會寫入資料）、Excel／PDF 匯出
- **未執行**：正式站、真的把指令貼到 ChatGPT（用模擬的回覆測匯入）、實體手機、螢幕報讀器；「只有 MP4」只有單元測試，沒有在新版畫面另外做瀏覽器實測；價格市調與商品市調沒有動也沒有另外重測畫面
- **Current Problems**：無已知問題
- **Risks**：
  - 擴充人物是依條件生成的，等於在目標族群內放大，不代表真實市場比例；畫面與報告都有聲明
  - 生成器的合理性檢查（`plausible`）比原庫嚴，原庫有 6 位不符合（25 歲以下高所得），只用來檢查新生成的人
  - 來源與欄位關係寫在 `limits` 的文字行，格式被改就讀不到
  - 歷史清單的主分數仍是劇本分，貼文分以「貼文另計」顯示
- **Next Step**：使用者實際跑一筆市調時，看耗時與畫面／Excel／PDF 是否一致。這個分支只剩 handoff commit 未推，下次推 main 一起帶上
- **Pitfalls**：
  - 改稿面板的輸入框名稱：改稿是「改善草稿」，依劇本起草是「貼文草稿」
  - 「更多動作」是 `<details>`，套用改稿後會保持展開，自動化測試要直接設 `open`，不要用點擊切換
  - 文案和劇本的項目都有 `share` 這個鍵，判斷貼錯欄要用「是否含另一種內容才有的鍵」
  - `taste()` 會讀全文與最後一句，口號要先拿掉再算，否則會間接加分
  - 用登入卡登入後的分頁，Chrome 不讓腳本執行（安全檢查），只能用畫面點選與截圖驗收
  - Chrome 視窗是最大化時 `resize_window` 無效；手機寬度可在頁面內放一個同網域 390px 的 iframe 來看（登入狀態會帶進去）
  - Preview 上「預覽驗收-精準B」是修正前建立的（種子 2128239627），修正後重測會換一批擴充人物，屬正常
  - 裝置上 `git status` 顯示 20 多個檔案被修改是換行符號造成的；用 `git -c core.autocrlf=true status` 看才是真的
- **Git**：`feature/market-sampling-split`，基準 `b661f18`（= origin/main）

---
# 前一任務：AI 市調室「一鍵產生改善版本」
- **Status**：**12/31 已在 origin/main（`b661f18`，使用者推送）**；正式站沒有另外做驗收，Preview 也沒有驗收
- **Completed**：結果頁「最優先建議」下方加入口；規則改稿（只刪或搬既有句子）；原版／草稿對照、差異標記、可編輯；沒有安全改法時提供手動編輯與 ChatGPT 改稿指令／貼回；「套用並重測」建立下一個版本並記錄來源；比較改成和來源版本比，V1.0／V1.1 分列；手動修改與「新增市調」草稿的離開／取代保護
- **Remaining**：使用者 push 分支 → Preview 驗收 → 決定是否上線
- **Key Decisions / Reasons**：
  - 專案沒有文字生成服務 → 只做規則改稿；ChatGPT 是手動替代流程，明示要自己貼回
  - 規則改稿不新增任何字，改完用 `protectedDiff()` 核對數字、連結、否定詞、條件句、標籤、名字、末句；不過就不產生
  - 處理「依這次結果排序最前面、又能安全修改」的一個問題，並說明哪個更前面的問題沒處理（B05 排第一的是分享意願，規則不代寫）
  - 有反轉詞時不刪開頭（那是反轉的前提）；鋪陳含生活情境、名字、數字、否定、條件時不刪，改用搬移
  - 來源版本不加欄位，寫在新版本第一個結果的 `limits`（`改稿來源：V1｜規則改稿｜版本：乙`），用 `sourceOf()` 讀
  - 影片檔不帶到改稿後的新版本（影片對應的是舊文字）
  - **手動重測改回沿用原版人數**（13:35 那版是重測一律 1,000，這份需求要求沿用）；新增、複製、另存仍是 1,000
  - 草稿產生完全在瀏覽器，不呼叫後端
- **Important Modified Files**：新增 `src/components/MarketImprove.tsx`；修改 `src/lib/market.ts`、`src/components/{MarketReport,MarketRoom}.tsx`、`src/app/api/admin/market/route.ts`、`scripts/check-market.mjs`、`docs/AI市調室.md`
- **Validation**（雲端 Linux 複本）：check-market 30 項、`check:analytics`、`tsc --noEmit`、`npm run lint`、`npm run build` PASS；相同設定下新舊程式 24 組分析結果相同；Chromium 桌機 1280／手機 390：改稿流程 79/79、手機補測 8/8（影片附件、ChatGPT 評分待評估）、樣本流程 42/42、單一版本流程 44/44、A/B 另存 18/18（全部隔離假資料）
- **未執行**：Preview、正式站、真的把指令貼到 ChatGPT、實體手機、螢幕報讀器；價格市調的「補上原文」畫面只有程式判斷沒有瀏覽器實測
- **Risks**：規則改稿可能刪掉作者想保留的開場（例如 B05 的「凡事要往好處想。」其實是歪理的前提），所以草稿可編輯、分數不保證變好；`limits` 文字若被改格式，來源關係會讀不到
- **Next Step**：`git push origin feature/market-improve` → Preview 驗收 → 通過後才 `git push origin HEAD:main`
- **Pitfalls**：
  - 這個分支包含還沒推的 handoff commit（`8388e14`）
  - 測試時桌機、手機共用資料會被「相同內容直接開啟既有結果」影響，要在兩輪之間重置假資料
  - 句子切分用「連續句尾標點算一句」，和評分用的切法不同（評分的切法不能動，會改分數）
- **Git**：`feature/market-improve`，基準 `8388e14`（其上游 `6a51143` = origin/main）

---
# 前一任務：AI 市調室預設樣本設定
- 補充（一鍵改稿任務更動）：手動重測現在沿用原版人數；下面「重測一律回到 1,000 人」的描述已被取代。
- **Status**：**12/31 已上線**（使用者推 `6a51143` 到 origin/main，Vercel 正式部署「就緒」），正式站唯讀驗收通過；沒有經過 Preview
- **Completed**：一般市調預設 1,000 人（輸入沒指定也是 1,000）；快速 100 人只在表單手動選；重測／複製／另存都回到 1,000；族群反應不再只取 100 人；毒舌審查（100 位嚴格型）改成結果頁獨立區塊並寫進 PDF／Excel；結果頁、PDF、Excel 都顯示實際人數、目標人數、分析方式；不足 1,000 時顯示實際人數與原因；隨機分組種子固定
- **Remaining**：第一次在正式站實跑 1,000 人市調時，確認耗時與「畫面＝Excel＝PDF」人數一致；有作品關聯影片後確認 24H／72H 顯示
- **Key Decisions / Reasons**：
  - 不新增資料欄位：人數沿用結果裡原有的 `want／eligible／n／strict.n`，說明文字由 `shortReason()` 即時算，舊紀錄也適用
  - 重測一律回到 1,000 人（符合「100 人只限主動選擇」）；上一版是 100 人時表單會提示，人數不同的兩版只並列、不判高下
  - 短影音自動受眾一定含「短影音娛樂觀眾」，所以多數影片市調實際約 600 多人（目標 1,000），畫面會寫原因；沒有改受眾邏輯
  - 分組種子由「每次執行的編號」改成固定值，重測時同一個人分到同一組
  - `fingerprintText` 改 rules:3，同內容重跑會建立新結果，不沿用舊的
- **Important Modified Files**：`src/lib/market.ts`、`src/app/api/admin/market/route.ts`、`src/components/{MarketReport,MarketRoom}.tsx`、`src/components/marketPrint.ts`、`scripts/check-market.mjs`、`docs/AI市調室.md`
- **Validation**（雲端 Linux 複本）：check-market 26 項、`check:analytics`、`tsc --noEmit`、`npm run lint`、`npm run build` PASS；相同人數設定下新舊程式 24 組結果完全相同；最重情境（6 個售價、1,000 人）132 ms；Chromium 桌機 1280／手機 390：樣本流程 42/42（畫面＝API 資料＝Excel＝PDF；V1 資料逐字不變）、單一版本流程 44/44、A/B 另存 18/18（後兩者在千分位格式調整前跑的）
- **正式站驗收（12/31，Chrome，只看不存）**：原有 6 個分頁可開；未登入 401；新增表單預設「1,000 人（預設）＋毒舌審查 100 人」，毒舌市調「100 位嚴格型受眾」（都沒送出）；既有紀錄 B05（V3，64 分）與 B01（78.7）照原本的 100 人顯示「實際 100／目標 100」、毒舌審查獨立區塊、三狀態、「原版建議文字」；頁面無橫向溢出
- **未執行**：正式站實跑 1,000 人（會寫入資料，沒做）、已關聯影片的 24H／72H 顯示（正式站目前沒有已關聯的紀錄）、Preview、實體手機
- **Risks**：歷史清單與清單匯出沒有人數欄（要看單筆報告）；ChatGPT 流程的人數是「受眾摘要的人數」，不是逐人模擬
- **Next Step**：使用者實際跑一筆 1,000 人市調確認；本機有 1 個只改 handoff.md 的 commit 未推，下次推 main 時一起帶上
- **Pitfalls**：
  - 這個分支包含前一任務還沒推的 handoff commit（`1a1c21f`），推 main 時會一起上去
  - 測試「重測後 V2 是 1,000 人」時，文案含「毛孩」會自動選寵物飼主（444 人）；要驗 1,000 人請用不含受眾關鍵字的文案
- **Git**：`feature/market-default-sample`；origin/main = `6a51143`（12/31 使用者推送）

---
# 前一任務：AI 市調室清楚化（第一階段）
- **Status**：Preview 驗收通過（12/31）並已上線；正式站已隨下一個任務一起唯讀驗收（見上）
- **Completed**：影片結果頁改「劇本預測｜來源」標題＋劇本／成片／成效三狀態、單一主按鈕與一項優先建議；ChatGPT 匯入要 11 項成片齊全、核對 testKey、沒文字不給劇本分；影片建議用語修正；版本並列；關聯時可選實際發布版本；A/B 影片市調可「把某一版另存成單一市調」再關聯（帶入劇本、影片、系列、受眾，原紀錄不動）；A/B 分數表兩個版本時手機不用橫向捲動
- **Remaining**：正式站唯讀驗收（需使用者登入後台）；本機還有 1 個只改 handoff.md 的 commit 未推
- **Key Decisions / Reasons**：
  - 分數、門檻、舊紀錄不重算（新舊 market.ts 45 組輸入分數相同）；舊紀錄保留原文並標「原版建議文字」
  - `fingerprintText` 改 rules:2，相同內容重測會建立新版本拿到新用語
  - 成效只算給 `track.prediction.version`；多版本 A/B 影片市調擋下「新的」影片關聯（沒有欄位記錄哪一版），不改資料結構
  - 成片不完整時不存 film，缺項寫進該結果的 limits
- **Important Modified Files**：`src/lib/{market,marketVerify}.ts`、`src/components/{MarketReport,MarketRoom}.tsx`、`src/components/marketPrint.ts`、`src/app/api/admin/market/route.ts`、`scripts/check-market.mjs`、`docs/AI市調室.md`
- **Validation**（雲端 Linux 複本）：check-market 25 項、`check:analytics`、`tsc --noEmit`、`npm run lint`、`npm run build` PASS；Chromium 桌機 1280／手機 390：單一版本流程 44/44、A/B 另存流程 18/18（假資料；44 項是在分數表寬度調整前跑的，該調整只影響 A/B 表格）；非影片結果頁、影片 PDF／Excel 內容另驗 PASS；手機 390×844 首屏主按鈕底部在 728
- **Preview 驗收（12/31，Chrome，真實 Private Blob）**：原有 6 個分頁可開；未登入 401；舊紀錄 B05（79.5 歷史紀錄）與舊規則紀錄顯示三狀態、無 0、標「原版建議文字」；新增短影音 → 加入成片（上傳 27KB MP4）→ V2；指令含 testKey；錯版拒收、缺 1 項提示補件不採用、11 項齊全才顯示成片；V1 不套用 V2 成片；版本並列；A/B 另存 C2 成單一市調並建立成功；頁面無橫向溢出
- **未執行**：真的用 ChatGPT 看影片、Preview 上「已關聯影片」的 24H／72H 顯示（Preview 沒有平台影片，可選數 FB 0／IG 0／YT 0，只驗到「等待發布」）、Preview 手機尺寸、正式站、實體手機、螢幕報讀器
- **Risks / 後續設計**：
  - A/B 版本對應需要新欄位（建議 `track.prediction.variant`）；舊追蹤紀錄沒有值，只能標「無法確認」
  - 已經關聯過的多版本紀錄仍保留，畫面不顯示成效，但「成效驗證」分頁照舊列入
  - 新評分規則另開版本，先用多集盲測資料分受眾、平台、時間窗驗證
- **Next Step**：正式站驗收（只看不存，並用真實已發布影片確認 24H／72H 顯示）；通過後 `git push origin HEAD:main` 補上 handoff 紀錄
- **Pitfalls**：
  - 工作資料夾目前停在 `feature/market-room-clarity`，**驗收前不要 `git push origin HEAD:main`**（會直接上正式站）
  - 測試假資料不可給「未滿時間窗」的影片快照，真實同步不會產生
  - 「複製」出來的 A/B 草稿至少要兩版，不能拿來拆成單一版本；要用結果頁的「另存成單一市調」
  - 另存後的新紀錄沒有成片評估（testKey 會不同），要重新匯入；影片發布後才另存，不算發布前預測
  - 後台沒有刪除功能（只有封存）。Preview 測試資料已於 12/31 由 Vercel 儲存區刪除整個 `market/preview/`（使用者同意）；Preview 下次開啟會自動重建 B01～B05。清的時候只能進到 `market/preview/` 裡面全選，不要在 `market/` 那一層選（旁邊就是正式資料）
  - 本機起 `next start` 要 `setsid` 並重導輸入輸出，否則指令卡住
- **Git**：`feature/market-room-clarity`，程式 `955ef75`；origin/main = `533f317`（12/31 使用者推送）

---
# 前一任務：AI 市調室 V1.0
## Current Task（2026-12-31）：AI 市調室 V1.0
- **Status**：開發完成、**12/31 已上線**（`a5ef983`；之後的詢價單修正見下一節），正式站唯讀驗收通過
- **Completed**：後台新增「AI 市調室」分頁（新增市調／歷史紀錄／成效驗證＋右上角設定）；六種模式；1,000 位合成人物；V1.0／V1.1 評分；重測版本；ChatGPT 複製指令與貼回；Excel 匯入（預覽、差異、防重複）；Excel／PDF 匯出；平台影片關聯、預測鎖定、24H／72H／7天驗證
- **Remaining**：
  1. 第一支作品加入追蹤並配對後，核對驗證頁數字與「24H／72H／7天」分頁一致
  2. 匯入真正的「萌點AI市調室_首輪盲測.xlsx」（專案內找不到，目前人物為依配額產生的合成資料，B01～B05 用使用者摘要）
  3. 未做：自動呼叫 AI API、影片畫面與聲音解析、圖片辨識、PDF 內文讀取、實際成交歸因
- **Key Decisions / Reasons**：
  - 沿用 private Blob JSON，沒有 SQL 資料表（專案本來就沒有資料庫）；不新增套件（Excel 讀寫自寫，PDF 用瀏覽器列印）
  - 專案沒有任何 AI 服務 → 預設規則模擬，另提供 ChatGPT 手動流程；兩種方法分數不混用
  - 預測在第一次加入追蹤時鎖定，且必須早於發布時間才列入驗證
  - YouTube 只列原生數字、不排名（沿用既有政策）
- **Important Modified Files**：新增 `src/lib/{market,marketVerify,marketStore,marketFiles,marketGuard,personas,xlsx}.ts`、`src/components/Market*.tsx`、`src/components/marketPrint.ts`、`src/app/api/admin/market/`、`scripts/check-market.mjs`、`docs/AI市調室.md`；修改 `src/app/admin/analytics/page.tsx`（加分頁）、`src/lib/privateStore.ts`（二進位與刪除）、`src/lib/syncLock.ts`（加 market 鎖）、`package.json`（檢查指令）
- **Validation**：`npm run check:analytics` PASS（含 check-market 20 項）；`tsc --noEmit`、`eslint`、`next build` PASS；Chromium 端到端 60/60（桌機＋iPhone 尺寸，隔離假資料）；未登入 401；既有 reels.json／youtube.json 測試前後雜湊相同。測試時的程式含下方尚未 commit 的 inquiry／calculator 修改
- **Preview 驗收（12/31，Chrome）**：六種模式、Private Blob 讀寫、圖片與 5MB 影片直傳、偽裝檔案擋下並刪除、未登入 6 個端點皆 401、ChatGPT 貼回、追蹤鎖定（等待發布）、重測 V1/V2 比較、Excel 匯出、樣本不足提示、原有 6 個分頁可開啟、/printing-notes 正常
- **正式站驗收（12/31，只看不存）**：原有 6 個分頁正常；未登入 401；5 筆盲測已建立；可選影片 FB 40／IG 32／YT 1；B01～B05 沒有相符的已發布影片
- **未執行**：真實影片配對後的快照顯示、真正的盲測 Excel、上線後的 FB／IG／YT 實際同步
- **Risks**：Vercel Blob 進階操作免費額度 2,000 次／月（12/31 已用 388），每次市調約 4 次；規則與價格接受度的參數是假設值，未經真實數據校正；儲存沒有原子鎖
- **Next Step**：/admin 類別篩選驗收（已推送）；AI 市調室：B01～B05 發布前先貼劇本重測、再加入成效追蹤（預測第一次加入就鎖定；盲測原始紀錄只有 V1.0）
- **Pitfalls**：
  - 使用者 Chrome 的 WOT 擴充功能會把預覽網址標成惡意網站，要由使用者自行放行
  - `feature/ai-market-room` 以 `cb7c87c` 為基準建立，不含 inquiry／calculator／handoff 的未 commit 修改；工作資料夾已有同一批檔案，**不要直接 checkout 該分支**，上線後用 `git reset feature/ai-market-room`（不加 --hard）對齊
  - Preview 若出現 503，是 `ADMIN_PASSWORD` 或 `PRIVATE_BLOB_READ_WRITE_TOKEN` 沒勾 Preview
- **Git**：`feature/ai-market-room` = `a5ef983`；開發前備份 `refs/backup/before-market-room` = `dc549fb`（含當時未 commit 的修改）

---
# 前一任務：官網價格對齊 V5
## Current Task（2026-12-30）：官網價格對齊「3D模型價目表」V5
- **Status**（12/31）：價格更新**已上線並驗收**（`cb7c87c`）；後續修正「詢價單玻璃罩依產品類型判斷」已上線（`cb7a048`）
- **Completed**：公仔 7–15cm 每檔 +600（7cm 2,299 … 15cm 6,099），改標「含玻璃罩」；估價器與印製須知移除玻璃罩（小 300／大 600）加購；首頁、估價器、委託須知文案同步；估價器帶到詢價單的公仔一律為「含玻璃罩」
- **未變動（與 V5 相同）**：其他產品、質感相框、禮盒、加急
- **Key Decision / Reason**：售價已含玻璃罩，保留加購會重複計價，故移除
- **Modified Files**：`src/app/calculator/page.tsx`、`src/app/printing-notes/page.tsx`、`src/app/inquiry/page.tsx`、`src/app/page.tsx`
- **Validation**：`tsc --noEmit`、`eslint`、`next build` PASS；9 檔價格與 V5 逐一比對一致；本機啟動後 /、/printing-notes、/calculator、/inquiry 皆 200 且無「立體浮雕相片」。正式站 12/31 用 Chrome 驗收：/printing-notes 與 /calculator 9 檔價格正確、10cm＋禮盒＝4,099、無玻璃罩加購、無立體浮雕相片；首頁文案已更新。**未執行**：正式站實際送出詢價單
- **立體浮雕相片**：使用者 2026-12-31 決定下架；已從印製須知與估價器移除（產品類型、吋數尺寸、專用判斷）
- **詢價單玻璃罩**：/inquiry 改為產品類型含「公仔」即「玻璃罩：是」，移除 `glass` 網址參數；`tsc`、`eslint`、`next build` PASS；12/31 本機實測 8 種情境送出內容正確（6 種產品、舊網址 glass=true、估價器帶入），攔截送出、未建立真詢價單。**12/31 已上線**（`cb7a048`），正式站驗收通過（6 種產品、舊網址、估價器帶入；只看畫面，未送單）
- **詢價單下拉選單**（12/31）：補上估價器的產品類型與 7、9、11、13、14cm；`tsc`、`eslint`、`next build` PASS，本機實測估價器 7～15cm 帶入後「畫面顯示＝實際送出」（攔截送出）。**12/31 已上線**（`9573a8e`），正式站以 9cm 驗收通過
- **後台類別篩選**（12/31）：/admin 補上「Q版公仔（寵物/人像）」；`tsc`、`eslint`、`next build` PASS，本機用假資料實測篩選正確。`d8e4a32` 已推送到 origin/main，**正式站待驗收**
- **Next Step**：使用者 commit＋push（inquiry、calculator、handoff.md）→ 驗收 /inquiry；再決定是否補齊下拉選單
- **Pitfalls**：Cowork 不能 git push，要從使用者的終端機推；價格有兩份（calculator 的 sizePricing、printing-notes 的 figurePrices），要一起改；電腦端 Cowork 磁碟已滿，建置改用 /tmp
- **Git**：branch `feature/ga-analytics-v2`，`cb7c87c` = origin/main（本次 handoff.md 驗收紀錄尚未 commit）

---
# 前一任務（以下為 12/29 紀錄，未重新查證）

## Task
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
