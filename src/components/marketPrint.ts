// 匯出 PDF：開啟乾淨的列印頁，由瀏覽器「另存為 PDF」。中文字型由系統提供，不用另裝套件。
import { DISCLAIMER, domainOf, FILM_DIMS, filmOf, LEVELS, METHOD_LABEL, MODE_LABEL, fixText, postModel, postOf, SAMPLING, SAMPLING_LABEL, shortReason, SOURCE_LABEL, type IndexRow, type Project, type Result, type Version } from "@/lib/market";
import { NOT_ENOUGH, NO_ISSUE, summarize, TYPE_LABEL, VERDICTS } from "@/lib/marketAudit";

const e = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const day = (iso: string) => new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });
const list = (a: string[]) => (a.length ? `<ul>${a.map((x) => `<li>${e(x)}</li>`).join("")}</ul>` : "<p>無</p>");
const table = (head: string[], rows: unknown[][]) => `<table><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${e(c ?? "未評估")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

/** 回傳錯誤訊息；成功回空字串 */
function print(title: string, body: string): string {
  const w = window.open("", "_blank");
  if (!w) return "瀏覽器擋住了列印視窗，請允許這個網站開啟彈出視窗後再試一次。";
  w.document.write(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${e(title)}</title><style>@page{size:A4;margin:16mm}body{font:12pt/1.6 "Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif;color:#2C2A29}h1{font-size:18pt;margin:0}h2{font-size:13pt;margin:16px 0 4px;border-bottom:2px solid #FF7E40;break-after:avoid}table{width:100%;border-collapse:collapse;font-size:10.5pt}th,td{border:1px solid #ddd;padding:4px 6px;text-align:left}tr{break-inside:avoid}.s{font-size:28pt;font-weight:900}.n{background:#FFF0ED;padding:6px 10px;font-size:10.5pt}ul{margin:4px 0;padding-left:20px}</style></head><body>${body}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
  return "";
}
const NOTE = '<p class="n">本報告為模擬結果，不是真人問卷，也不代表實際流量或成交率。模擬留言與拒絕原因皆由系統生成。</p>';

export function printReport(p: Project, v: Version, r: Result): string {
  const x = r.variants[r.pick], models = Object.keys(x.scores);
  const isVideo = domainOf(v.input) === "video", film = isVideo ? filmOf(v, x.label) : null, roast = v.input.mode === "roast";
  const po = v.input.mode === "video" ? postOf(v, r.pick) : null, pm = po ? postModel(po.x) : "";
  const sum = x.audit ? summarize(x.audit) : null, t = r.retest;
  return print(p.name, `<h1>${e(p.name)}　V${v.no}</h1><p>${e(MODE_LABEL[v.input.mode])}｜${e(METHOD_LABEL[r.method])}｜${r.n ? `實際 ${r.n.toLocaleString("en-US")} 位虛擬消費者（目標 ${r.want.toLocaleString("en-US")}；${e(r.segments.join("、"))}）｜` : ""}${e(day(r.at))}</p>${r.method === "rule" ? `<p>分析方式：${e(SAMPLING)}</p>` : ""}${shortReason(r, roast) ? `<p>人數說明：${e(shortReason(r, roast))}</p>` : ""}${NOTE}
${isVideo ? `<h2>劇本預測｜${e(SOURCE_LABEL[r.method])}</h2><p>評估對象：劇本文字　測試版本 V${v.no}　人數為虛擬消費者，非真人問卷</p>` : ""}<p><span class="s">${e(r.score ?? "—")}</span> / 100　${LEVELS[r.level].dot} <b>${e(LEVELS[r.level].text)}</b>（模型 ${e(r.model)}）</p>
<p>抽樣：${r.sample ? `${e(SAMPLING_LABEL[r.sample.mode])}；原庫 ${r.sample.base} 位${r.sample.mode === "precise" ? `＋擴充 ${r.sample.extra} 位（合成，種子 ${r.sample.seed}、生成器 ${e(r.sample.gen)}）` : ""}；抽樣識別碼 ${e(r.sample.id)}` : "未知（舊紀錄沒有記）"}</p><p class="n">${e(DISCLAIMER)}</p>
<h2>重點${isVideo ? "（劇本）" : ""}</h2>${table(["最大優勢", "最大問題", "最優先改善"], [[x.best || "—", x.worst || (x.audit ? NO_ISSUE : "—"), fixText(x)]])}
${r.compare ? `<h2>版本比較</h2><p>${e(r.compare.winner ? `${r.level === "go" || r.level === "tune" ? "建議版本" : "相對較好（整體仍偏低）"}：${r.compare.winner}。` : "")}${e(r.compare.note)}</p>${r.compare.lean ? `<p>初步傾向：<b>${e(r.compare.lean)}</b>（資料不足，不是贏家判定，建議實測）</p>` : ""}${r.compare.issues?.length ? `<p>各版本審查成立的問題</p>${list(r.compare.issues)}` : ""}` : ""}
${v.input.mode === "video" ? `<h2>社群文案（另外評分，不併入劇本）</h2>${po ? `<p>${e(SOURCE_LABEL[po.r.method])}｜文案模型 ${pm}｜分數 ${e(po.x.scores[pm] ?? "未評估")}</p>${table(["最大問題", "最優先改善"], [[po.x.worst || (po.x.audit ? NO_ISSUE : "—"), fixText(po.x)]])}${table(["項目", "分數"], po.x.dims.map((d) => [d.label, d.score]))}` : "<p>尚未提供，可選填</p>"}` : ""}${isVideo ? `<h2>成片評估</h2>${film ? `<p>ChatGPT 回報已檢視，請核對版本</p>${table(["項目", "分數"], FILM_DIMS.map((d) => [d.label, film[d.key]]))}` : "<p>尚未分析畫面與聲音</p>"}` : ""}<h2>評分</h2>${table(["項目", ...r.variants.map((y) => y.label)], [...models.map((m) => [`總分 ${m}`, ...r.variants.map((y) => y.scores[m])]), ...x.dims.map((d, i) => [d.label, ...r.variants.map((y) => y.dims[i].score)])])}
${r.variants.some((y) => y.main.accept !== undefined) ? `<h2>模擬購買反應</h2>${table(["版本", "售價", "願意買或詢問", "毛利率"], r.variants.map((y) => [y.label, y.price ? `NT$${y.price}` : "未填", y.main.accept === undefined ? null : `${y.main.accept}%`, y.margin ? `${y.margin.rate}%` : "未填成本"]))}` : ""}
<h2>拒絕原因（模擬）</h2>${list(x.rejects.map((y) => `${y.reason}（${y.pct}%）`))}<h2>改善建議</h2>${x.fixes.length ? list(x.fixes) : `<p>${e(fixText(x))}</p>`}<h2>毒舌審查${x.strict && !roast ? `（獨立計算：${x.strict.n} 位嚴格型受眾 ${e(x.strict.score ?? "未評估")} 分，不併入主分數）` : ""}</h2>${list(x.roast.map((y) => `${y.q} ${y.a}${y.fix ? ` 改法：${y.fix}` : ""}`))}
<h2>AI 自我審查結果</h2>${sum ? `<p>內容類型：${e(x.type ? TYPE_LABEL[x.type] : "")}｜評估來源：${e([...new Set(x.audit!.map((a) => a.source))].join("＋") || SOURCE_LABEL[r.method])}｜資料涵蓋率 ${x.coverage}%${r.level === "none" ? `（${NOT_ENOUGH}）` : ""}</p>${table(["初步發現", "審查成立", "撤銷誤判", "不適用", "資料不足", "待驗證風險"], [[sum.found, sum.confirmed, sum.rejected, sum.na, sum.insufficient, sum.risk]])}${table(["裁決", "項目", "初步判斷", "依據或理由", "扣分"], x.audit!.map((a) => [VERDICTS[a.verdict].text, a.item, a.claim, [...a.evidence, ...a.counter.map((z) => `反證：${z}`), a.reason].join("；"), `${a.raw} → ${a.final}`]))}` : "<p>舊紀錄，沒有經過審查，原樣保留。</p>"}
${t ? `<h2>修改前後反向驗證（和 V${t.base} 比，同一批人、同一套規則）</h2><p><b>${e(t.verdict)}</b>　${e(t.model)}：V${t.base} ${e(t.before ?? "未評估")} → V${v.no} ${e(t.after ?? "未評估")}</p>${table(["檢查", "結果", "說明"], t.checks.map((c) => [c.q, c.ok === null ? "無法判斷" : c.ok ? "通過" : "注意", c.note]))}${t.wrong.length ? list(t.wrong) : ""}` : ""}
${r.checks.length ? `<h2>《鳥有歪理》檢查</h2>${list(r.checks.map((c) => `${c.ok === null ? "未評估" : c.ok ? "符合" : "不符合"}｜${c.label}：${c.note}`))}` : ""}<h2>方法與限制</h2>${list(r.limits)}`);
}
export const printList = (rows: IndexRow[], status: (r: IndexRow) => string) =>
  print("AI 市調歷史紀錄", `<h1>AI 市調歷史紀錄</h1><p>共 ${rows.length} 筆｜${e(day(new Date().toISOString()))}</p>${NOTE}${table(["日期", "名稱", "類型", "版本", "方法", "模擬分數", "建議", "實際驗證"], rows.map((r) => [day(r.createdAt).split(" ")[0], r.name, MODE_LABEL[r.mode], `V${r.versions}`, METHOD_LABEL[r.method], r.score ?? "資料不足", LEVELS[r.level].text, status(r)]))}`);
