"use client";

// 市調結果：第一屏只放分數、決策、優勢、問題、優先改善；其餘收在可展開區塊
import { useEffect, useRef, useState, type ReactNode } from "react";
import MarketImprove, { Marked } from "@/components/MarketImprove";
import { box, btn, call, download, field, primary, PrivateMedia, tw, type Home } from "@/components/MarketRoom";
import { printReport } from "@/components/marketPrint";
import { NO_ISSUE, summarize, TYPE_LABEL, VERDICTS, GATES, KEEP, confirmed } from "@/lib/marketAudit";
import { decide, diffConditions, diffSentences, DISCLAIMER, diffVersions, domainOf, fixText, modelById, postModel, postOf, SAMPLING_LABEL, sourceOf, FILM_DIMS, filmOf, LEVELS, mainResult, METHOD_LABEL, MIN_COVERAGE, MODE_LABEL, MODELS, SAMPLING, shortReason, SOURCE_LABEL, stripTitle, versionFacts, videoStatus, WORDING, type Input, type Project, type Result, type VariantResult, type Version } from "@/lib/market";
import { actualLine, PLATFORM_NAME, suggestVideos, type Tracked } from "@/lib/marketVerify";

const show = (n: number | null | undefined) => (n === null || n === undefined ? "未評估" : n);
function Fold({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return <details open={open} className={box}><summary className="px-4 sm:px-5 py-4 text-sm font-extrabold text-brand-dark cursor-pointer">{title}</summary><div className="px-4 sm:px-5 pb-5 text-xs sm:text-sm font-semibold text-brand-dark space-y-3">{children}</div></details>;
}
function Bar({ label, value, sub }: { label: string; value: number | null; sub?: string }) {
  return (
    <div>
      <div className="flex justify-between gap-2"><span className="min-w-0">{label}{sub && <span className="text-brand-muted">　{sub}</span>}</span><span className={`font-black shrink-0 ${value === null ? "text-gray-500" : ""}`}>{show(value)}</span></div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden mt-1">{value !== null && <div className="h-full rounded-full bg-brand-orange/80" style={{ width: `${value}%` }} />}</div>
    </div>
  );
}

/** 自我審查結果：預設收合，點開才看每一項的證據與理由。顏色之外都有文字標示 */
function AuditFold({ x, title = "AI 自我審查結果", source }: { x: VariantResult; title?: string; source: string }) {
  if (!x.audit) return <Fold title={title}><p className="text-brand-muted">這是舊規則的紀錄，沒有經過審查，分數與建議原樣保留。按「修改後重新測試」就會用新的審查規則。</p></Fold>;
  const n = summarize(x.audit), order = ["CONFIRMED", "RISK_ONLY", "REJECTED", "INSUFFICIENT_EVIDENCE", "NOT_APPLICABLE"] as const, c = x.counts;
  const cells: [string, number, string][] = [["初步發現問題", n.found, ""], ["審查成立", n.confirmed, "🔴"], ["撤銷誤判", n.rejected, "🟢"], ["不適用", n.na, "⚪"], ["資料不足", n.insufficient, "⚪"], ["待驗證風險", n.risk, "🟡"]];
  return (
    <details className={box}>
      <summary className="px-4 sm:px-5 py-4 text-sm font-extrabold text-brand-dark cursor-pointer">{title}<span className="block sm:inline text-xs font-semibold text-brand-muted">　成立 {n.confirmed}・撤銷 {n.rejected}・風險 {n.risk}・涵蓋率 {x.coverage}%</span></summary>
      <div className="px-4 sm:px-5 pb-5 text-xs sm:text-sm font-semibold text-brand-dark space-y-3">
        <dl className="grid grid-cols-3 sm:grid-cols-6 gap-2">{cells.map(([t, v, d]) => <div key={t} className="rounded-xl bg-gray-50 border border-gray-200 p-2 text-center"><dt className="text-[11px] text-brand-muted">{d} {t}</dt><dd className="text-lg font-black">{v}</dd></div>)}</dl>
        <p>內容類型：{x.type ? TYPE_LABEL[x.type] : "未記錄"}　評估來源：{source}　資料涵蓋率：{x.coverage}%</p>
        {c && c.estSecs !== null && <p className="text-brand-muted">原始輸入 {c.raw} 字；實際台詞 {c.spoken} 字（角色名稱 {c.speaker}、標點 {c.punct}、分鏡 {c.shot}、表情動作 {c.action}、製作說明 {c.note}，都不算配音）。預估配音 {c.estSecs} 秒；實際影片 {c.realSecs === null ? "未提供" : `${c.realSecs} 秒`}。</p>}
        {order.map((o) => { const list = x.audit!.filter((a) => a.verdict === o); return list.length > 0 && (
          <details key={o} open={o === "CONFIRMED"}>
            <summary className="cursor-pointer font-black min-h-[36px]">{VERDICTS[o].dot} {VERDICTS[o].text}（{list.length}）</summary>
            <ul className="space-y-2 pt-1">{list.map((a) => (
              <li key={a.key} className={`rounded-xl border p-3 break-words ${VERDICTS[o].tone}`}>
                <p className="font-black">【{VERDICTS[o].text}】{a.dim}｜{a.item}</p>
                <p>初步判斷：{a.claim}</p>
                {a.evidence.length > 0 && <p>支持證據：{a.evidence.join("、")}</p>}
                {a.counter.length > 0 && <p>反方證據：{a.counter.join("、")}</p>}
                <p>裁決理由：{a.reason}</p>
                <p>扣分：{a.raw} → {a.final}　{a.needFix ? `需要修改：${a.fix}` : "不需要修改"}</p>
                <p className="text-[11px]">八道審查：{GATES.map((g, i) => `${g}${a.gates[i] === null ? "－" : a.gates[i] ? "✓" : "✗"}`).join("　")}</p>
              </li>
            ))}</ul>
          </details>
        ); })}
        <p className="text-[11px] text-brand-muted">扣分單位是總分的分數。八道審查的「✗」是這項批評沒有通過那一道，所以不能扣分；「－」是不需要或無法判斷。</p>
      </div>
    </details>
  );
}

/** 版本並列：名稱、時長來源、開場、反轉、成片明細 */
function Facts({ cols }: { cols: { name: string; v: Version; k: number }[] }) {
  const data = cols.map((c) => ({ ...c, f: versionFacts(c.v.input, c.v.input.variants[c.k]), film: filmOf(c.v, c.v.input.variants[c.k].label) }));
  const rows: [string, (d: (typeof data)[number]) => ReactNode][] = [
    ["時長", (d) => d.f.duration], ["開場", (d) => d.f.opening], ["反轉", (d) => d.f.twist], ["成片評估", (d) => (d.film ? "ChatGPT 回報已檢視，請核對版本" : "尚未分析畫面與聲音")],
    ...(data.some((d) => d.film) ? FILM_DIMS.map((x): [string, (d: (typeof data)[number]) => ReactNode] => [`成片｜${x.label}`, (d) => d.film?.[x.key] ?? "未評估"]) : []),
  ];
  return (
    <div className="overflow-x-auto"><table className="w-full table-fixed text-xs font-semibold"><thead><tr className="text-left text-brand-muted"><th className="w-24">項目</th>{data.map((d) => <th key={d.name} className="pl-2 break-words">{d.name}</th>)}</tr></thead>
      <tbody>{rows.map(([t, get]) => <tr key={t} className="border-t border-brand-border/60 align-top"><th scope="row" className="py-1.5 text-left font-bold">{t}</th>{data.map((d) => <td key={d.name} className="py-1.5 pl-2 break-words">{get(d)}</td>)}</tr>)}</tbody></table></div>
  );
}

/** ChatGPT 手動流程的一份指令＋貼回。劇本與社群貼文各用一份，核對碼不同，貼錯欄會被擋下 */
function Gpt({ p, v, post, onSaved }: { p: Project; v: Version; post?: boolean; onSaved: (p: Project) => void }) {
  const [prompt, setPrompt] = useState("");
  const [paste, setPaste] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const part = post ? "post" : "script", what = post ? "貼文評估" : "ChatGPT 分析", back = post ? "貼回貼文評估結果" : "貼回 AI 分析結果";
  useEffect(() => { call("", { action: "prompt", id: p.id, version: v.no, part }).then((j) => setPrompt(j.prompt)).catch((e) => setNote({ ok: false, text: e.message })); }, [p.id, v.no, part]);
  const copy = async () => { try { await navigator.clipboard.writeText(prompt); setNote({ ok: true, text: "已複製指令。" }); } catch { setNote({ ok: true, text: "瀏覽器不允許自動複製，請從「查看指令內容」手動複製。" }); } };
  return (
    <div className="space-y-2 rounded-xl border border-brand-border p-3">
      <p className="font-black">{post ? "社群貼文（只評貼文，不讀劇本）" : domainOf(v.input) === "video" ? "劇本（不看貼文）" : "分析指令"}</p>
      <button type="button" className={btn} disabled={!prompt} onClick={copy}>{prompt ? `複製${post ? "貼文評估指令" : " ChatGPT 分析指令"}` : "產生指令中…"}</button>
      {prompt && <details><summary className="cursor-pointer text-brand-muted">查看指令內容</summary><textarea readOnly rows={8} aria-label={post ? "貼文評估指令" : "分析指令"} className={`${field} font-mono !text-[11px]`} value={prompt} /></details>}
      <textarea rows={4} aria-label={back} placeholder={`貼上 ChatGPT 對「${what}」的完整回覆（JSON）`} className={field} value={paste} onChange={(e) => setPaste(e.target.value)} />
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? "text-sky-800" : "font-bold text-rose-700"}>{note.text}</p>}
      <button type="button" className={primary} disabled={!paste.trim()} onClick={() => call("", { id: p.id, action: "paste", version: v.no, text: paste, part }).then((j) => { setPaste(""); onSaved(j.project); }).catch((e) => setNote({ ok: false, text: e.message }))}>{back}</button>
    </div>
  );
}

function TrackPanel({ p, home, version, save, extra }: { p: Project; home: Home; version: number; save: (links: Record<string, string>, version: number) => Promise<void>; extra: ReactNode }) {
  const [no, setNo] = useState(p.track?.prediction.version ?? version);
  const multi = (p.versions.find((x) => x.no === no)?.input.variants.length ?? 1) > 1 && domainOf(p.versions[0].input) === "video";
  const [links, setLinks] = useState<Record<string, string>>({ ...(p.track?.links ?? {}) });
  const [busy, setBusy] = useState(false);
  const row = home.rows.find((r) => r.id === p.id);
  return (
    <div className={`${box} p-4 sm:p-5 space-y-3 border-brand-orange text-xs font-semibold text-brand-dark`}>
      <h4 className="text-sm font-black">成效追蹤：選擇對應的平台影片</h4>
      <p className="text-brand-muted">還沒發布就先不選，直接儲存；發布並同步後再回來配對。同一作品三個平台各選一支。</p>
      {!p.track && p.versions.length > 1 && <label className="block font-bold">實際發布的是哪一版？<select className={field} value={no} onChange={(e) => setNo(Number(e.target.value))}>{p.versions.map((y) => <option key={y.no} value={y.no}>V{y.no}　{tw(y.at)}</option>)}</select></label>}
      {multi && <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 font-bold text-amber-800 space-y-2"><p>這筆有多個版本，系統沒有欄位記錄實際發布的是哪一版。請把實際發布的那一版另存成單一市調，再到那一筆關聯影片。劇本與影片會帶過去；成片評估要在新的那筆重新匯入。</p>{extra}</div>}
      {(["FB", "IG", "YT"] as const).map((pf) => {
        const hints = row ? suggestVideos(row, home.videos, pf) : [];
        const opts = home.videos.filter((v) => v.platform === pf);
        return (
          <div key={pf} className="space-y-1">
            <label className="font-bold">{PLATFORM_NAME[pf]}
              <select className={field} value={links[pf] ?? ""} onChange={(e) => setLinks({ ...links, [pf]: e.target.value })}>
                <option value="">等待發布／不關聯</option>
                {links[pf] && !opts.some((v) => v.key === links[pf]) && <option value={links[pf]}>{links[pf]}（平台資料中找不到）</option>}
                {opts.map((v) => <option key={v.key} value={v.key}>{tw(v.at)} {v.episode} {v.title.slice(0, 26) || "（無文案）"}</option>)}
              </select>
            </label>
            {!links[pf] && hints.map((h) => <button key={h.v.key} type="button" className="block w-full text-left rounded-xl bg-brand-peach-light border border-brand-peach px-3 py-2" onClick={() => setLinks({ ...links, [pf]: h.v.key })}>推薦：{h.v.episode} {h.v.title.slice(0, 30)}（{h.why.join("、")}）— 點一下選用，確認後再儲存</button>)}
          </div>
        );
      })}
      {p.track && <p className="text-brand-muted">預測已鎖定：V{p.track.prediction.version}・{METHOD_LABEL[p.track.prediction.method]}・{tw(p.track.prediction.at)}。之後修改或重測都不會變更。</p>}
      <button type="button" className={primary} disabled={busy || (!p.track && multi && Object.values(links).some(Boolean))} onClick={() => { setBusy(true); save(links, no).finally(() => setBusy(false)); }}>{busy ? "儲存中…" : "確認並儲存"}</button>
    </div>
  );
}

export default function MarketReport({ id, notice, home, onBack, onChanged, onRetest, onVerify, onSplit, guard, setDirty }: { id: string; notice: string; home: Home; onBack: () => void; onChanged: () => void; onRetest: (p: Project, input: Input, focus?: "post") => void; onVerify: () => void; onSplit: (input: Input) => void; guard: (fn: () => void) => void; setDirty: (b: boolean) => void }) {
  const cmp = useRef<HTMLElement>(null);
  const [work, setWork] = useState<Tracked | null>(null);
  const [workErr, setWorkErr] = useState("");
  const actualRef = useRef<HTMLDivElement>(null);
  const [p, setP] = useState<Project | null>(null);
  const [msg, setMsg] = useState(notice);
  const [err, setErr] = useState("");
  const [no, setNo] = useState(0);
  const [rid, setRid] = useState("");
  const [model, setModel] = useState("");
  const [pick, setPick] = useState(-1);
  const [panel, setPanel] = useState<"" | "fix" | "track" | "gpt" | "export" | "improve">("");
  const [impPost, setImpPost] = useState(false);
  const detail = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const [expand, setExpand] = useState(false);
  useEffect(() => { call(`?id=${id}`).then((j) => setP(j.project)).catch((e) => setErr(e.message)); }, [id]);
  // 直接捲到結果，手機第一屏就看得到分數與建議
  const ready = !!p;
  useEffect(() => { if (ready) top.current?.scrollIntoView(); }, [ready]);

  // 有關聯影片才讀實測快照
  const linkKey = Object.values(p?.track?.links ?? {}).join();
  useEffect(() => {
    if (!linkKey) return;
    call("?view=verify").then((j) => { setWork((j.works as Tracked[]).find((w) => w.id === id) ?? null); setWorkErr(j.platformError ? `${j.platformError} 資料讀取失敗` : ""); }).catch((e) => setWorkErr(e.message));
  }, [id, linkKey]);

  if (!p) return <p className={`${box} p-10 text-center text-xs font-bold ${err ? "text-rose-700" : "text-brand-muted"}`}>{err || "載入中…"} <button type="button" className="underline" onClick={onBack}>返回</button></p>;
  const v = p.versions.find((x) => x.no === no) ?? p.versions[p.versions.length - 1];
  const r: Result = v.results.find((x) => x.id === rid) ?? mainResult(v);
  const k = pick >= 0 && pick < r.variants.length ? pick : r.pick;
  const x = r.variants[k];
  const domain = domainOf(v.input);
  const models = MODELS.filter((m) => m.domain === domain && m.id in x.scores); // 只列這筆結果真的算過的模型
  const mid = model && models.some((m) => m.id === model) ? model : r.model;
  const score = x.scores[mid] ?? null;
  const issues = x.audit && confirmed(x.audit).length;
  const level = decide(score, x.coverage, r.thresholds, issues);
  const source = r.method === "ai_group" ? "AI模擬推估（ChatGPT 手動貼回，系統核對原文）" : "規則檢測＋虛擬受眾評估（不是 AI 逐人語意分析，也不是真人市調）";
  const L = LEVELS[level];
  const seed = r.method === "history", own = v.results.filter((y) => y.part !== "post");
  // 有改稿來源就和來源版本比（可能不是上一版），否則和上一版比
  const src = sourceOf(v);
  const prev = (src && p.versions.find((y) => y.no === src.no)) || p.versions.find((y) => y.no === v.no - 1);
  const diff = prev ? diffVersions(prev, v, src?.label || undefined) : null;
  const rt = r.retest && r.retest.base === prev?.no ? r.retest : null;
  const marks = diff ? diffSentences(diff.texts.before, diff.texts.after, domain) : null;
  const priced = r.variants.length > 1 && r.variants.every((y) => y.price && y.main.accept !== undefined);
  const isVideo = domain === "video";
  const roastMode = v.input.mode === "roast";
  // 人數與分析方式：一律用這筆結果當時存下的數字，舊紀錄不改
  const people = seed ? "尚待實際驗證" : r.method === "ai_group" ? `ChatGPT 依 ${r.n.toLocaleString("en-US")} 位受眾的摘要估計整體反應（非逐人、非真人問卷）` : `實際模擬 ${r.n.toLocaleString("en-US")} 位${roastMode ? "嚴格型" : ""}虛擬消費者（非真人問卷；目標 ${r.want.toLocaleString("en-US")} 位）`;
  const why = seed ? "" : shortReason(r, roastMode);
  const sampleInfo = <>
    <span className="block">{people}{!seed && `・${r.segments.join("、")}`}</span>
    {r.method === "rule" && <span className="block">分析方式：{SAMPLING}</span>}
    {!seed && (r.sample ? <span className="block">{r.sample.mode === "precise" ? "精準市調" : "一般市調"}：原庫 {r.sample.base.toLocaleString("en-US")} 位{r.sample.mode === "precise" && `＋擴充 ${r.sample.extra.toLocaleString("en-US")} 位（合成）`}{r.segments.length > 1 && `・${r.sample.match === "all" ? "符合全部" : "符合任一項"}`}</span> : <span className="block">抽樣設定：未知（舊紀錄沒有記）</span>)}
    {r.groups && <span className="block">隨機分組，各版本實際人數：{Object.entries(r.groups).map(([g, ids]) => `${g} ${ids.length} 位`).join("、")}</span>}
    {why && <span className="block text-amber-700">人數說明：{why}。{r.n < 100 ? "人數少，結果僅供參考。" : ""}</span>}
  </>;
  const st = videoStatus(p, v, k);
  const hasScript = !!stripTitle(v.input.variants[k]?.text ?? "");
  const oldWording = isVideo && r.method === "rule" && !r.limits.includes(WORDING);
  const openGpt = () => guard(() => setPanel("gpt"));
  // 社群貼文有自己的結果（文案模型）；和劇本分開，不合併
  const po = v.input.mode === "video" ? postOf(v, k) : null, pm = po ? postModel(po.x) : "", poScore = po ? po.x.scores[pm] ?? null : null, poLv = po ? decide(poScore, po.x.coverage, r.thresholds, po.x.audit && confirmed(po.x.audit).length) : "none", poLevel = po ? LEVELS[poLv] : null;
  const openImprove = (post: boolean) => guard(() => { if (panel === "improve" && impPost === post) setPanel(""); else { setImpPost(post); setPanel("improve"); } });
  const sameScript = prev && isVideo && hasScript && (prev.input.variants.find((y) => y.label === v.input.variants[k]?.label)?.text ?? "") === (v.input.variants[k]?.text ?? "");
  const nextAction = {
    addVideo: ["加入成片", () => onRetest(p, v.input)], rate: ["用 ChatGPT 評估成片", openGpt], link: ["連結發布影片", () => guard(() => setPanel("track"))],
    actual: ["查看實際成效", () => actualRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })],
  }[st.next] as [string, () => void];
  const missing = [!st.hasVideo && "同版影片檔", st.hasVideo && !st.film && "成片評估 11 項", st.link !== "linked" && "此版本的平台影片關聯", st.link === "linked" && !work?.videos.some((y) => y.windows.h72.state === "ok") && "72H 快照"].filter(Boolean).join("、");
  // 多版本無法記錄發布的是哪一版：把其中一版帶到新的單一市調（原紀錄不動）
  const split = isVideo && v.input.variants.length > 1 ? <div className="flex flex-col sm:flex-row flex-wrap gap-2">{v.input.variants.map((y) => <button key={y.label} type="button" className={btn} onClick={() => onSplit({ ...v.input, mode: "video", split: false, auto: false, name: `${p.name}｜${y.label}`.slice(0, 80), variants: [{ ...y, label: MODE_LABEL.video }] })}>把「{y.label}」另存成單一市調</button>)}</div> : null;
  const act = async (body: object, ok: string) => { setErr(""); try { const j = await call("", { id: p.id, ...body }); setP(j.project); setMsg(ok); onChanged(); return true; } catch (e) { setErr((e as Error).message); return false; } };
  const toggle = (t: typeof panel) => guard(() => setPanel(panel === t ? "" : t));
  const copy = async (text: string, ok: string) => { try { await navigator.clipboard.writeText(text); setMsg(ok); } catch { setMsg("瀏覽器不允許自動複製，請從下方文字框手動複製。"); } };

  return (
    <div ref={top} className="space-y-4 scroll-mt-24">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={onBack}>← 返回</button>
        <h3 className="text-base font-black text-brand-dark min-w-0 flex-1 basis-40 break-words">{p.name}</h3>
        {p.versions.length > 1 && <select aria-label="版本" className={`${field} !w-auto`} value={v.no} onChange={(e) => { const n = Number(e.target.value); guard(() => { setNo(n); setRid(""); setPick(-1); setPanel(""); }); }}>{p.versions.map((y) => <option key={y.no} value={y.no}>V{y.no}　{tw(y.at)}</option>)}</select>}
      </div>
      {msg && <p role="status" className="rounded-2xl bg-sky-50 border border-sky-200 p-3 text-xs font-bold text-sky-800">{msg}</p>}
      {err && <p role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">{err}</p>}

      {isVideo && (
        <section className={`${box} p-4 sm:p-6 space-y-3 text-brand-dark`} aria-label="市調結果摘要">
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" className={primary} onClick={nextAction[1]}>{nextAction[0]}</button>
            <button type="button" className={btn} onClick={() => onRetest(p, p.versions[p.versions.length - 1].input)}>修改劇本重測</button>
          </div>
          <div className={`grid md:grid-cols-2 ${v.input.mode === "video" ? "xl:grid-cols-4" : "xl:grid-cols-3"} gap-2 text-xs font-semibold`}>
            <div className="rounded-2xl border border-brand-border p-3 space-y-1">
              <h4 className="text-sm font-black">劇本預測｜{SOURCE_LABEL[r.method]}</h4>
              <p className="flex flex-wrap items-center gap-2"><span className={score === null || level === "none" ? "text-xl font-black text-gray-500" : "text-4xl font-black"}>{level === "none" && score !== null ? `已評估部分 ${score}` : score ?? "未評估"}</span>{score !== null && <span className={`rounded-xl border px-2 py-1 font-black ${L.tone}`}>{L.dot} {L.name}</span>}</p>
              <p>評估對象：{hasScript ? "劇本文字" : seed ? "歷史劇本（只有總分）" : "沒有劇本文字"}</p>
              <p>測試版本 V{v.no}{r.variants.length > 1 ? `・${x.label}` : ""}　規則版本 {mid}</p>
              {sameScript && <p className="text-brand-muted">劇本文字和 V{prev!.no} 相同（沒有修改），用這個版本的條件重算。</p>}
              <p className="text-brand-muted">{sampleInfo}</p>
              {own.length > 1 && <select aria-label="分析方法" className={field} value={r.id} onChange={(e) => { const n = e.target.value; guard(() => { setRid(n); setPick(-1); }); }}>{own.map((y) => <option key={y.id} value={y.id}>{METHOD_LABEL[y.method]} {tw(y.at)}</option>)}</select>}
              <div className="rounded-xl bg-brand-peach-light p-2">
                <p className="text-[11px] font-bold text-brand-muted">最優先建議</p>
                <p className="font-black break-words">{seed ? "貼上劇本重測，才有各項分析" : fixText(x)}</p>
                {!seed && x.worst && <p>依據：{x.worst}</p>}
                {r.method === "rule" && issues === 0 && <p className="text-[11px] text-brand-muted">規則只檢查看得出來的缺點，不能證明好不好笑；沒有缺點的劇本分數會很接近，請以實測為準。</p>}
                {oldWording && !seed && <p className="text-[11px] text-brand-muted">舊規則的紀錄（V{v.no}，{tw(r.at)}），沒有經過自我審查，保留原文。重測會用新的審查規則。</p>}
              </div>
              <button type="button" className={`${btn} w-full`} aria-expanded={panel === "improve" && !impPost} onClick={() => openImprove(false)}>一鍵產生改善版本</button>
            </div>
            {v.input.mode === "video" && (
              <div className="rounded-2xl border border-brand-border p-3 space-y-1" aria-label="社群文案">
                <h4 className="text-sm font-black">社群文案｜{po ? SOURCE_LABEL[po.r.method] : "尚未提供"}</h4>
                {po && poLevel ? <>
                  <p className="flex flex-wrap items-center gap-2"><span className={poScore === null ? "text-xl font-black text-gray-500" : "text-4xl font-black"}>{poScore ?? "未評估"}</span>{poScore !== null && <span className={`rounded-xl border px-2 py-1 font-black ${poLevel.tone}`}>{poLevel.dot} {poLevel.name}</span>}</p>
                  <p>評估對象：社群貼文（只讀貼文，不讀劇本）</p>
                  <p>測試版本 V{v.no}　文案模型 {pm}</p>
                  <p className="text-brand-muted">和劇本用同一批虛擬消費者；分數各算各的，不平均。</p>
                  <div className="rounded-xl bg-brand-peach-light p-2">
                    <p className="text-[11px] font-bold text-brand-muted">最優先建議</p>
                    <p className="font-black break-words">{fixText(po.x)}</p>
                    {po.x.worst && <p>依據：{po.x.worst}</p>}
                  </div>
                  <button type="button" className={`${btn} w-full`} aria-expanded={panel === "improve" && impPost} onClick={() => openImprove(true)}>一鍵產生改善版本</button>
                </> : <>
                  <p className="text-base font-black text-gray-600">尚未提供，可選填</p>
                  <p className="text-brand-muted">沒有貼文不會算零分，也不會拉低劇本分數。</p>
                  <button type="button" className={`${btn} w-full`} onClick={() => onRetest(p, v.input, "post")}>貼上我的文案</button>
                  {hasScript && <button type="button" className={`${btn} w-full`} aria-expanded={panel === "improve" && impPost} onClick={() => openImprove(true)}>依劇本產生貼文草稿</button>}
                </>}
              </div>
            )}
            <div className="rounded-2xl border border-brand-border p-3 space-y-1">
              <h4 className="text-sm font-black">成片評估</h4>
              {st.film ? <><p className="text-base font-black">ChatGPT 回報已檢視，請核對版本</p><p>11 項明細在「詳細評分」。</p></> : <p className="text-base font-black text-gray-600">尚未分析畫面與聲音</p>}
              <p className="text-brand-muted">{st.hasVideo ? "本版本已附影片" : "本版本未附影片"}</p>
              {st.notes.map((t) => <p key={t} className="text-amber-700">⚠ {t}</p>)}
            </div>
            <div ref={actualRef} className="rounded-2xl border border-brand-border p-3 space-y-1">
              <h4 className="text-sm font-black">發布後成效</h4>
              {st.link === "none" && <p className="text-base font-black text-gray-600">尚未關聯發布影片</p>}
              {st.link === "other" && <p className="font-bold">已關聯的是 V{p.track!.prediction.version}，本版本沒有成效資料。</p>}
              {st.link === "ambiguous" && <p className="font-bold text-amber-700">無法確認發布的是哪一版，成效不算給任何版本。</p>}
              {st.link === "linked" && (work ? <>
                {work.videos.map((y) => <div key={y.key}><p className="font-black">{PLATFORM_NAME[y.platform]}</p><p>24H：{actualLine(y.windows.h24)}</p><p>72H：{actualLine(y.windows.h72)}</p></div>)}
                {work.gone.map((pf) => <p key={pf} className="text-amber-700">{PLATFORM_NAME[pf]}：影片已不在平台資料中</p>)}
              </> : <p>{workErr || "讀取中…"}</p>)}
              {st.link === "linked" && workErr && work && <p className="text-amber-700">{workErr}</p>}
              <button type="button" className="underline min-h-[36px]" onClick={onVerify}>到成效驗證</button>
            </div>
          </div>
          {level === "none" && !seed && hasScript && <p className="text-xs font-bold text-amber-700">⚠ 暫無法完整評估：能評估的項目只占權重 {x.coverage}%（需要 {MIN_COVERAGE}%）。上面的分數只代表查得到的部分。</p>}
          {v.input.detected && <p className="text-xs font-bold text-sky-800">{v.input.detected}</p>}
          {r.compare && <p className="rounded-2xl p-3 text-sm font-black bg-gray-100">劇本比較：{r.compare.winner ? `相對較好：${r.compare.winner}` : r.compare.limited ? "差異有限，沒有明確贏家" : "資料不足，無法比較"}<span className="block text-xs font-semibold">{r.compare.note}　發布前請確認實際要發的版本。</span></p>}
          {r.compare?.lean && <p className="rounded-2xl bg-sky-50 border border-sky-200 p-3 text-sm font-black text-sky-800">初步傾向：{r.compare.lean}<span className="block text-xs font-semibold">分數較高、審查成立的問題也較少；但各版查得到的項目不夠（{r.variants.map((y) => `${y.label} 涵蓋率 ${y.coverage}%`).join("、")}），這不是贏家判定，建議實測。</span></p>}
          {!!r.compare?.issues?.length && <div className="text-xs font-semibold"><p className="font-black">各版本審查成立的問題</p><ul className="list-disc pl-5">{r.compare.issues.map((y) => <li key={y}>{y}</li>)}</ul></div>}
          <details>
            <summary className="cursor-pointer text-xs font-bold text-brand-muted min-h-[36px]">更多動作</summary>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-2">
              <button type="button" className={btn} onClick={() => { setExpand(true); setTimeout(() => detail.current?.scrollIntoView({ behavior: "smooth" }), 50); }}>查看詳細分析</button>
              <button type="button" className={btn} aria-expanded={panel === "fix"} onClick={() => toggle("fix")}>產生改善建議</button>
              <button type="button" className={btn} aria-expanded={panel === "track"} onClick={() => toggle("track")}>{p.track ? "成效追蹤中" : "加入成效追蹤"}</button>
              <button type="button" className={btn} aria-expanded={panel === "export"} onClick={() => toggle("export")}>匯出報告</button>
              {!seed && <button type="button" className={btn} aria-expanded={panel === "gpt"} onClick={() => (panel === "gpt" ? setPanel("") : openGpt())}>用 ChatGPT 分析</button>}
            </div>
          </details>
        </section>
      )}

      {!isVideo && <section className={`${box} p-4 sm:p-6 space-y-3`} aria-label="市調結果摘要">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div><span className="block text-[11px] font-bold text-brand-muted">綜合評分（滿分 100）</span><span className={level === "none" && score !== null ? "text-xl font-black text-gray-500" : "text-5xl font-black text-brand-dark"}>{level === "none" && score !== null ? `已評估部分 ${score}` : score ?? "—"}</span></div>
          <div className={`rounded-2xl border px-4 py-3 ${L.tone}`}><span className="block text-[11px] font-bold">{L.dot} {L.name}</span><span className="block text-base font-black">{L.text}</span></div>
          <div className="text-[11px] font-bold text-brand-muted leading-relaxed">
            {own.length > 1 ? <select aria-label="分析方法" className="border border-gray-300 rounded-lg px-2 py-1.5 bg-white text-brand-dark" value={r.id} onChange={(e) => { const n = e.target.value; guard(() => { setRid(n); setPick(-1); }); }}>{own.map((y) => <option key={y.id} value={y.id}>{METHOD_LABEL[y.method]} {tw(y.at)}</option>)}</select> : <span className="text-brand-dark">{METHOD_LABEL[r.method]}</span>}
            {seed ? <span className="block">V1.0・尚待實際驗證</span> : sampleInfo}
            {models.length > 1 && <span className="inline-flex gap-1 mt-1">{models.map((m) => <button key={m.id} type="button" aria-pressed={mid === m.id} onClick={() => setModel(m.id)} className={`px-2 py-1 rounded-lg border ${mid === m.id ? "bg-brand-dark text-white" : "bg-white"}`}>{m.id} {show(x.scores[m.id])}</button>)}</span>}
          </div>
        </div>
        {r.compare && <p className={`rounded-2xl p-3 text-sm font-black ${r.compare.winner ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-700"}`}>{r.compare.winner ? (["go", "tune", "keep"].includes(r.level) ? `建議版本：${r.compare.winner}` : `相對較好：${r.compare.winner}（整體仍偏低，先改善再投入）`) : r.compare.limited ? "差異有限，沒有明確贏家" : "資料不足，無法比較"}<span className="block text-xs font-semibold mt-0.5">{r.compare.note}</span></p>}
        {r.compare?.lean && <p className="rounded-2xl bg-sky-50 border border-sky-200 p-3 text-sm font-black text-sky-800">初步傾向：{r.compare.lean}<span className="block text-xs font-semibold">分數較高、審查成立的問題也較少；但各版查得到的項目不夠（{r.variants.map((y) => `${y.label} 涵蓋率 ${y.coverage}%`).join("、")}），這不是贏家判定，建議實測。</span></p>}
          {!!r.compare?.issues?.length && <div className="text-xs font-semibold"><p className="font-black">各版本審查成立的問題</p><ul className="list-disc pl-5">{r.compare.issues.map((y) => <li key={y}>{y}</li>)}</ul></div>}
        {level === "none" && !seed && <p className="text-xs font-bold text-amber-700">⚠ 暫無法完整評估：能評估的項目只占權重 {x.coverage}%（需要 {MIN_COVERAGE}%）。請補上文字內容{domain === "product" ? "、尺寸、材質與售價" : ""}，或用 ChatGPT 流程補齊。</p>}
        {seed ? <p className="text-sm font-semibold text-brand-muted">這筆只有總分，沒有劇本與各項分數。按「修改後重新測試」貼上劇本，就能得到完整分析。</p> : (
          <dl className="grid sm:grid-cols-3 gap-2 text-sm">
            {([["最大優勢", x.best, "bg-emerald-50"], ["最大問題", x.worst, "bg-orange-50"], ["最優先改善", x.topFix, "bg-brand-peach-light"]] as const).map(([t, d, c]) => <div key={t} className={`rounded-2xl p-3 ${c}`}><dt className="text-[11px] font-bold text-brand-muted">{t}</dt><dd className="font-extrabold text-brand-dark break-words">{t === "最優先改善" ? fixText(x) : d || (x.audit && t === "最大問題" ? NO_ISSUE : level === "none" ? "資料不足" : "沒有抓到明顯項目")}</dd></div>)}
          </dl>
        )}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-1">
          <button type="button" className={`${btn} col-span-2`} aria-expanded={panel === "improve"} onClick={() => openImprove(false)}>一鍵產生改善版本</button>
          <button type="button" className={btn} onClick={() => { setExpand(true); setTimeout(() => detail.current?.scrollIntoView({ behavior: "smooth" }), 50); }}>查看詳細分析</button>
          <button type="button" className={btn} aria-expanded={panel === "fix"} onClick={() => toggle("fix")}>產生改善建議</button>
          <button type="button" className={`${btn} !bg-brand-orange !text-white !border-brand-orange`} onClick={() => onRetest(p, p.versions[p.versions.length - 1].input)}>修改後重新測試</button>
          {domain === "copy" && <button type="button" className={btn} aria-expanded={panel === "track"} onClick={() => toggle("track")}>{p.track ? "成效追蹤中" : "加入成效追蹤"}</button>}
          <button type="button" className={btn} aria-expanded={panel === "export"} onClick={() => toggle("export")}>匯出報告</button>
          {!seed && <button type="button" className={btn} aria-expanded={panel === "gpt"} onClick={() => toggle("gpt")}>用 ChatGPT 分析</button>}
        </div>
      </section>}

      {panel === "fix" && <div className={`${box} p-4 sm:p-5 space-y-2 text-sm font-semibold text-brand-dark`}><h4 className="font-black">改善建議（依影響大小排序）</h4>{x.fixes.length ? <><ol className="list-decimal pl-5 space-y-1">{x.fixes.map((f) => <li key={f}>{f}</li>)}</ol><button type="button" className={btn} onClick={() => copy(x.fixes.map((f, n) => `${n + 1}. ${f}`).join("\n"), "已複製改善建議。")}>複製</button></> : <p className="text-brand-muted">{seed ? "資料不足，請先補上內容再測一次。" : fixText(x)}</p>}</div>}
      {panel === "track" && <TrackPanel key={v.no} p={p} home={home} version={v.no} extra={split} save={async (links, version) => { if (await act({ action: "track", links, version }, "已加入成效追蹤，預測已鎖定。到「成效驗證」查看實際數據。")) setPanel(""); }} />}
      {panel === "improve" && (
        <MarketImprove key={`${v.no}:${k}:${r.id}:${impPost}`} p={p} v={v} k={k} x={impPost ? po?.x ?? null : x} post={impPost} guard={guard} setDirty={setDirty} onClose={() => setPanel("")} onAddText={() => onRetest(p, v.input)}
          onApplied={(proj, n, reused) => {
            setP(proj); setNo(n); setRid(""); setPick(k); setPanel(""); setErr(""); onChanged();
            setMsg(reused ? `內容和既有的 V${n} 完全相同，直接開啟，沒有重複建立。` : `已建立 V${n}（改稿來源 V${v.no}）。V${v.no} 和它的成片評估、發布影片、實績都沒有變動。`);
            setTimeout(() => cmp.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
          }} />
      )}
      {panel === "export" && <div className={`${box} p-4 flex flex-wrap items-center gap-2`}><button type="button" className={btn} onClick={() => download(`?id=${p.id}&export=1`, `${p.name}.xlsx`).catch((e) => setErr(e.message))}>匯出 Excel</button><button type="button" className={btn} onClick={() => setErr(printReport(p, v, r))}>匯出 PDF</button><span className="text-[11px] font-semibold text-brand-muted">PDF 會開啟列印視窗，目的地選「另存為 PDF」。</span></div>}
      {panel === "gpt" && (
        <div className={`${box} p-4 sm:p-5 space-y-3 text-xs font-semibold text-brand-dark`}>
          <h4 className="text-sm font-black">用你的 ChatGPT 手動分析（不需要 API，系統不會產生費用）</h4>
          {isVideo && <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-800">要評估成片，請把 V{v.no} 的同一支影片交給 ChatGPT 實際檢視，再把結果匯回來。附了附件、檔名或秒數都不代表看過影片。系統不會自動傳送任何檔案。</p>}
          <ol className="list-decimal pl-5 space-y-1"><li>複製指令。</li><li>到 ChatGPT 貼上{v.input.variants.some((y) => y.files.length) ? "，並附上同樣的圖片或影片" : ""}。</li><li>把整段回覆貼回同一格。</li></ol>
          {po && <p className="text-brand-muted">劇本和社群貼文各有一份指令，結果也分開存。貼錯格會被擋下，不會覆蓋另一邊。</p>}
          <Gpt key={`${v.no}:s`} p={p} v={v} onSaved={(proj) => { setP(proj); setMsg("已存入 ChatGPT 結果。規則模擬的結果仍保留，可在上方切換。"); setPanel(""); setRid(""); onChanged(); }} />
          {v.input.mode === "video" && v.input.variants[k]?.post && <Gpt key={`${v.no}:p`} post p={p} v={v} onSaved={(proj) => { setP(proj); setMsg("已存入社群貼文的 ChatGPT 評估。劇本的結果沒有變動。"); setPanel(""); onChanged(); }} />}
        </div>
      )}

      {diff && (
        <section ref={cmp} aria-label="版本比較結果" className={`${box} p-4 sm:p-5 space-y-2 text-xs sm:text-sm font-semibold text-brand-dark scroll-mt-24`}>
          <h4 className="font-black">與 V{prev!.no} 比較（{diff.note}）</h4>
          {src && <p className="text-brand-muted">改稿來源：V{src.no}{src.label && `・${src.label}`}｜{src.how}{src.field && `（只改${src.field}，另一欄原樣帶過來）`}。這是模擬結果，不是真人訪談；分數可能持平或退步。</p>}
          {rt && (
            <div className="rounded-2xl border border-brand-border p-3 space-y-2" aria-label="反向驗證">
              <p className="font-black">{rt.part ? "社群貼文" : ""}反向驗證：{rt.verdict}<span className="block text-xs font-semibold text-brand-muted">用同一批人、同一套規則（{rt.model}・{rt.rules}）把 V{rt.base} 重算一次再比：{show(rt.before)} → {show(rt.after)}。V{rt.base} 原本的紀錄沒有變動。</span></p>
              <ul className="space-y-1">{rt.checks.map((c) => <li key={c.q}><b>{c.ok === null ? "－ 無法判斷" : c.ok ? "✓ 通過" : "△ 注意"}</b>　{c.q}{c.note}</li>)}</ul>
              {rt.wrong.length > 0 && <div><p className="font-black">檢討先前的建議</p><ul className="list-disc pl-5">{rt.wrong.map((w) => <li key={w}>{w}</li>)}</ul></div>}
            </div>
          )}
          {diff.differs.length > 0 && <p className="font-bold text-amber-700">比較條件不同，不判定高下：{diff.differs.join("；")}。V{prev!.no} {show(diff.before)}、V{v.no} {show(diff.after)}</p>}
          <table className="w-full max-w-md text-left"><thead><tr className="text-brand-muted"><th>評分模型</th><th>V{prev!.no}</th><th>V{v.no}</th><th>變動</th></tr></thead><tbody>
            {diff.scores.map((s) => { const d = s.before !== null && s.after !== null && !diff.differs.length ? Math.round((s.after - s.before) * 10) / 10 : null; return <tr key={s.model} className="border-t border-brand-border/60"><th scope="row" className="py-1.5">{s.model}</th><td className="font-black">{s.before ?? ""}</td><td className="font-black">{s.after ?? ""}</td><td>{d === null ? "" : d > 0 ? `▲ +${d}` : d < 0 ? `▼ ${d}` : "持平"}</td></tr>; })}
          </tbody></table>
          {diff.post && (
            <div className="space-y-1 border-t border-brand-border/60 pt-2">
              <p className="font-black">社群文案（另外評分，不併入劇本）{diff.post.method && `　方法不同：${diff.post.method}，不判定高下`}</p>
              <table className="w-full max-w-md text-left"><thead><tr className="text-brand-muted"><th>文案模型</th><th>V{prev!.no}</th><th>V{v.no}</th><th>變動</th></tr></thead><tbody>
                {diff.post.scores.map((z) => { const d = z.before !== null && z.after !== null && !diff.differs.length && !diff.post!.method ? Math.round((z.after - z.before) * 10) / 10 : null; return <tr key={z.model} className="border-t border-brand-border/60"><th scope="row" className="py-1.5">{z.model}</th><td className="font-black">{z.before ?? ""}</td><td className="font-black">{z.after ?? ""}</td><td>{d === null ? "" : d > 0 ? `▲ +${d}` : d < 0 ? `▼ ${d}` : "持平"}</td></tr>; })}
              </tbody></table>
              {diff.post.before !== diff.post.after ? (() => { const pmk = diffSentences(diff.post!.before, diff.post!.after, "copy"); return <div className="grid md:grid-cols-2 gap-3"><div className="space-y-1"><p className="font-black">貼文 V{prev!.no}</p>{diff.post!.before ? <Marked text={diff.post!.before} hit={pmk.removed} video={false} /> : <p className="text-brand-muted">尚未提供</p>}</div><div className="space-y-1"><p className="font-black">貼文 V{v.no}</p>{diff.post!.after ? <Marked text={diff.post!.after} hit={pmk.added} video={false} ins /> : <p className="text-brand-muted">尚未提供</p>}</div></div>; })() : <p className="text-brand-muted">貼文文字沒有修改。</p>}
            </div>
          )}
          {diff.pending && <p className="text-brand-muted">ChatGPT 評分：V{prev!.no} 有，V{v.no} 待評估（還沒匯入新的評分）。</p>}
          {marks && diff.texts.before !== diff.texts.after && (
            <div className="grid md:grid-cols-2 gap-3">
              <div className="space-y-1"><p className="font-black">原文 V{prev!.no}{diff.texts.label && r.variants.length > 1 ? `・${diff.texts.label}` : ""}</p><Marked text={diff.texts.before} hit={marks.removed} video={isVideo} /></div>
              <div className="space-y-1"><p className="font-black">改稿 V{v.no}</p><Marked text={diff.texts.after} hit={marks.added} video={isVideo} ins /></div>
            </div>
          )}
          {!diff.differs.length && ([["改善項目", diff.better], ["退步項目", diff.worse], ["仍然存在的問題", diff.still]] as const).map(([t, a]) => <div key={t}><p className="font-black">{t}</p>{a.length ? <ul className="list-disc pl-5">{a.map((y) => <li key={y}>{y}</li>)}</ul> : <p className="text-brand-muted">無</p>}</div>)}
        </section>
      )}
      {prev && !diff && rt && <p className="text-xs font-bold text-brand-dark">反向驗證：{rt.verdict}（V{rt.base} {show(rt.before)} → V{v.no} {show(rt.after)}，同一批人、同一套規則）。</p>}
      {prev && !diff && <p className="text-xs font-bold text-brand-muted">V{prev.no} 與 V{v.no} 不判定高下。{diffConditions(mainResult(prev), mainResult(v)).join("；") || "分析方法或模型不同"}。</p>}
      {prev && isVideo && (
        <Fold title={`V${prev.no}／V${v.no} 內容並列`}>
          <Facts cols={[{ name: `V${prev.no}`, v: prev, k: 0 }, { name: `V${v.no}`, v, k: 0 }]} />
          <p>發布前請確認實際要發的版本；成效只算給關聯時指定的那一版。{missing && `本版本缺：${missing}。`}</p>
          <button type="button" className={btn} onClick={onVerify}>到成效驗證</button>
        </Fold>
      )}

      {priced && (
        <section className={`${box} p-4 sm:p-5`}>
          <h4 className="text-sm font-black text-brand-dark mb-2">各價格的模擬接受度（不是實際成交率）</h4>
          <div className="overflow-x-auto"><table className="w-full text-xs sm:text-sm font-semibold min-w-[360px]"><thead><tr className="text-brand-muted text-left"><th className="py-1">售價</th><th>願意買或詢問</th><th>分數</th><th>毛利</th></tr></thead><tbody>{r.variants.map((y) => <tr key={y.label} className="border-t border-brand-border/60"><td className="py-2 font-black">NT${y.price!.toLocaleString()}</td><td>{y.main.accept}%</td><td>{show(y.scores[r.model])}</td><td>{y.margin ? `NT$${y.margin.amount.toLocaleString()}（${y.margin.rate}%）` : "未填成本"}</td></tr>)}</tbody></table></div>
        </section>
      )}

      {!seed && (
        <div ref={detail} className="space-y-3 scroll-mt-24" key={String(expand)}>
          {r.variants.length > 1 && <div role="group" aria-label="查看哪個版本" className="flex flex-wrap gap-2">{r.variants.map((y, n) => <button key={y.label} type="button" aria-pressed={n === k} onClick={() => guard(() => setPick(n))} className={`${btn} ${n === k ? "!bg-brand-dark !text-white" : ""}`}>{y.label}　{show(y.scores[mid])}</button>)}</div>}
          <section className={`${box} p-4 sm:p-5 space-y-2 text-xs sm:text-sm font-semibold text-brand-dark`} aria-label="毒舌審查">
            <h4 className="text-sm font-black">毒舌審查{roastMode ? "" : "（獨立計算，不併入主分數）"}</h4>
            {!roastMode && <p>{x.strict ? <>另外用 {x.strict.n} 位嚴格型受眾計算：<b className="text-lg font-black">{show(x.strict.score)}</b>{x.strict.score !== null && " 分"}</> : r.method === "ai_group" ? "這份是 ChatGPT 的回答，沒有另外的嚴格型受眾分數；可在上方切換到規則模擬查看。" : "資料不足，未評估。"}</p>}
            <details open={roastMode || expand}><summary className="cursor-pointer font-bold min-h-[36px]">逐題審查（{x.roast.length} 題）</summary><div className="space-y-3 pt-2">{x.roast.length ? x.roast.map((y) => <div key={y.q} className="border-b border-brand-border/60 pb-2 last:border-0"><p className="font-black">{y.q}</p><p>{y.a}</p>{y.fix && <p className="text-emerald-700">改法：{y.fix}</p>}</div>) : <p className="text-brand-muted">資料不足，未評估。</p>}</div></details>
          </section>
          {po && <Fold title={`社群文案評分（${pm}，只讀貼文，另外計算）`} open={expand}>
            {po.x.dims.map((d, n) => <div key={d.key}><Bar label={d.label} value={d.score} sub={`權重 ${modelById(pm)!.weights[n]}%`} />{d.good.length > 0 && <p className="text-emerald-700 mt-1">✓ {d.good.join("；")}</p>}{d.bad.map((b) => <p key={b.text} className="text-orange-700 mt-0.5">△ {b.text}{b.fix && `　→ ${b.fix}`}</p>)}</div>)}
            <p className="text-brand-muted">互動引導只在貼文這裡評，劇本那邊不看。{Object.entries(po.x.scores).map(([m, n]) => `${m} ${n ?? "未評估"}`).join("、")}。</p>
          </Fold>}
          <Fold title="詳細評分" open={expand}>
            {isVideo && models.length > 1 && <div role="group" aria-label="規則版本" className="flex flex-wrap gap-2">{models.map((m) => <button key={m.id} type="button" aria-pressed={mid === m.id} onClick={() => setModel(m.id)} className={`${btn} ${mid === m.id ? "!bg-brand-dark !text-white" : ""}`}>{m.id} {show(x.scores[m.id])}</button>)}</div>}
            {isVideo && x.best && <p>最大優勢：{x.best}</p>}
            {x.dims.map((d, n) => <div key={d.key}><Bar label={d.label} value={d.score} sub={`權重 ${modelById(mid)!.weights[n]}%${d.na ? "・不適用，不計分" : d.score === null && x.audit ? "・資料不足，不計分" : d.base !== undefined && d.base !== null ? `・內容 ${d.base}，套用受眾特徵後 ${d.score}` : ""}`} />{d.good.length > 0 && <p className="text-emerald-700 mt-1">✓ {d.good.join("；")}</p>}{d.bad.map((b) => <p key={b.text} className="text-orange-700 mt-0.5">△ {b.text}{b.fix && `　→ ${b.fix}`}</p>)}</div>)}
            {domain === "video" && <div className="pt-2 space-y-1"><p className="font-black">成品影片項目</p>{FILM_DIMS.map((d) => <p key={d.key} className="flex justify-between"><span>{d.label}</span><span className={st.film ? "font-black" : "text-gray-500"}>{show(st.film?.[d.key])}</span></p>)}{!st.film && <p className="text-brand-muted">{x.secs ? `片長 ${x.secs.value} 秒（${x.counts?.realSecs ? "影片實際長度" : x.secs.real ? "實際或你填的" : "預估秒數，依台詞字數"}）。` : ""}系統沒有影音解析能力；要評估成品，請用 ChatGPT 流程並附上影片。</p>}</div>}
            {r.checks.length > 0 && <div className="pt-2 space-y-1"><p className="font-black">《鳥有歪理》專屬檢查</p>{r.checks.map((c) => <p key={c.label}>{c.ok === null ? "⚪ 未評估" : c.ok ? "✅ 符合" : "❌ 不符合"}　{c.label}：{c.note}</p>)}</div>}
          </Fold>
          <AuditFold x={x} source={source} title={po ? "AI 自我審查結果（劇本）" : undefined} />
          {po && <AuditFold x={po.x} title="AI 自我審查結果（社群文案）" source={po.r.method === "ai_group" ? "AI模擬推估（ChatGPT 手動貼回，系統核對原文）" : "規則檢測＋虛擬受眾評估（不是 AI 逐人語意分析，也不是真人市調）"} />}
          <Fold title="不同族群反應">
            {x.general && <><Bar label={`選定受眾（${x.main.n} 人）`} value={x.main.score} /><Bar label={`一般大眾對照（${x.general.n} 人）`} value={x.general.score} /></>}
            {x.segments.length ? x.segments.map((s) => <Bar key={s.name} label={s.name} value={s.score} sub={`${s.n} 人${s.n < 30 ? "・樣本少" : ""}`} />) : <p className="text-brand-muted">{r.method === "ai_group" ? "ChatGPT 流程只估計整體反應，沒有分族群。可切換到規則模擬查看。" : "資料不足，未評估。"}</p>}
          </Fold>
          <Fold title="消費者拒絕原因（模擬）">
            {x.main.decisions && <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{Object.entries(x.main.decisions).map(([d, n]) => <div key={d} className="rounded-xl bg-gray-50 border border-gray-200 p-2 text-center"><span className="block text-[11px] text-brand-muted">{d}</span><span className="text-lg font-black">{r.method === "ai_group" ? n : Math.round((n / Math.max(1, x.main.n)) * 1000) / 10}%</span></div>)}</div>}
            {x.rejects.length ? <ol className="list-decimal pl-5">{x.rejects.map((y) => <li key={y.reason}>{y.reason}（{y.pct}%）</li>)}</ol> : <p className="text-brand-muted">沒有資料。</p>}
          </Fold>
          <Fold title="模擬留言（系統生成，不是真實顧客留言）">{x.comments.length ? <ul className="space-y-2">{x.comments.map((c, n) => <li key={n} className="rounded-xl bg-gray-50 border border-gray-200 p-3"><span className="text-[11px] text-brand-muted">【{r.method === "ai_group" ? "AI 生成" : "規則生成"}】{c.who}</span><span className="block">{c.text}</span></li>)}</ul> : <p className="text-brand-muted">沒有資料。</p>}</Fold>
          <Fold title="改善建議">{x.fixes.length ? <ol className="list-decimal pl-5">{x.fixes.map((f) => <li key={f}>{f}</li>)}</ol> : <p className="text-brand-muted">{x.audit ? KEEP : "沒有抓到需要改的項目。"}</p>}</Fold>
          {r.compare && <Fold title="版本比較" open>{isVideo && <><Facts cols={v.input.variants.map((y, n) => ({ name: y.label, v, k: n }))} /><p>哪一版實際發布尚未記錄：A／B 成效無法分版歸屬。要看成效，請把實際發布的那一版另存成單一市調再關聯影片（最好在發布前做，才算發布前預測）。</p>{split}<button type="button" className={btn} onClick={onVerify}>到成效驗證</button></>}<div className="overflow-x-auto"><table className={`w-full ${r.variants.length > 2 ? "min-w-[360px]" : ""}`}><thead><tr className="text-left text-brand-muted"><th>項目</th>{r.variants.map((y) => <th key={y.label} className="text-right pl-2">{y.label}</th>)}</tr></thead><tbody><tr className="font-black border-t border-brand-border/60"><td className="py-1.5">總分（{r.model}）</td>{r.variants.map((y) => <td key={y.label} className="text-right pl-2">{show(y.scores[r.model])}</td>)}</tr>{r.compare.diffs.map((d) => <tr key={d.label} className="border-t border-brand-border/60"><td className="py-1.5">{d.label}</td>{d.values.map((n, q) => <td key={q} className="text-right pl-2">{show(n)}</td>)}</tr>)}</tbody></table></div>{([["勝出原因", r.compare.why], ["落敗原因", r.compare.lose], ["其他版本可保留的優點", r.compare.keep]] as const).map(([t, a]) => a.length > 0 && <div key={t}><p className="font-black">{t}</p><ul className="list-disc pl-5">{a.map((y) => <li key={y}>{y}</li>)}</ul></div>)}{r.groups && <p className="text-brand-muted">隨機分組：{Object.entries(r.groups).map(([g, ids]) => `${g} ${ids.length} 人`).join("、")}（名單已保存）</p>}</Fold>}
          <Fold title="分析方法及限制"><ul className="list-disc pl-5">{r.limits.map((l) => <li key={l}>{l}</li>)}<li>人物資料版本：{r.persona}；評分模型：{r.model}；分析時間：{tw(r.at)}</li><li>{r.sample ? `抽樣：${SAMPLING_LABEL[r.sample.mode]}；原庫 ${r.sample.base} 位、擴充 ${r.sample.extra} 位；種子 ${r.sample.seed ?? "不適用"}；生成器 ${r.sample.gen || "不適用"}；抽樣識別碼 ${r.sample.id}；毒舌審查與主樣本重疊 ${r.sample.overlap} 位` : "抽樣方式、種子、識別碼：未知（舊紀錄沒有記）"}</li><li>{DISCLAIMER}</li></ul></Fold>
          <Fold title="原始內容">{v.input.variants.map((y) => <div key={y.label} className="space-y-2"><p className="font-black">{y.label}{y.price ? `　NT$${y.price.toLocaleString()}` : ""}</p>{y.text && <p className="whitespace-pre-wrap break-words">{y.text}</p>}<div className="flex flex-wrap gap-2">{y.files.map((f) => <PrivateMedia key={f.path} file={f} className={f.kind === "video" ? "w-40 h-28" : undefined} />)}</div></div>)}<p className="text-brand-muted">{MODE_LABEL[v.input.mode]}</p></Fold>
        </div>
      )}
    </div>
  );
}
