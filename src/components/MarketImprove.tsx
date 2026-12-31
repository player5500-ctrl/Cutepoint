"use client";

// 一鍵產生改善版本：草稿只在瀏覽器裡，不計分、不寫入；按「套用並重測」才用既有流程建立下一個版本
import { useEffect, useMemo, useRef, useState } from "react";
import { box, btn, call, field, primary, runAnalyze } from "@/components/MarketRoom";
import { KEEP } from "@/lib/marketAudit";
import { buildRewritePrompt, diffSentences, domainOf, issuesOf, parseRewrite, postDraft, postInputOf, rowsOf, ruleRewrite, versionFacts, type Project, type Rewrite, type VariantResult, type Version } from "@/lib/market";

type Base = { text: string; how: "rule" | "chatgpt" | "none" | "draft"; changes: Rewrite["changes"] };
/** 標出有差異的句子：原文用刪除線、改稿用底線加粗（不只靠顏色） */
export function Marked({ text, hit, video, ins }: { text: string; hit: string[]; video: boolean; ins?: boolean }) {
  const left = [...hit], { head, rows } = rowsOf(text, video ? "video" : "copy");
  return (
    <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 whitespace-pre-wrap break-words">
      {head.map((h, n) => <p key={`h${n}`}>{h}</p>)}
      {rows.map((r, n) => <p key={n}>{r.prefix}{r.sents.map((s, m) => { const i = left.indexOf(s.trim()); if (i >= 0) left.splice(i, 1); return i < 0 ? <span key={m}>{s}</span> : ins ? <ins key={m} className="bg-emerald-100 text-emerald-900 font-black">{s}</ins> : <del key={m} className="bg-rose-100 text-rose-800">{s}</del>; })}</p>)}
    </div>
  );
}

/** post＝只改社群貼文（用文案規則，看不到劇本）；否則只改劇本或主要文字。x＝那一欄自己的評分結果 */
export default function MarketImprove({ p, v, k, x, post, guard, setDirty, onClose, onApplied, onAddText }: {
  p: Project; v: Version; k: number; x: VariantResult | null; post?: boolean; guard: (fn: () => void) => void; setDirty: (b: boolean) => void;
  onClose: () => void; onApplied: (p: Project, no: number, reused: boolean) => void; onAddText: () => void;
}) {
  const source = v.input.variants[k], input = useMemo(() => (post ? postInputOf(v.input, k) : v.input), [post, v.input, k]), at = post ? 0 : k;
  const variant = input.variants[at], domain = domainOf(input), video = domain === "video";
  const original = variant.text.replace(/\r\n/g, "\n").trim();
  // 還沒有貼文：可以依劇本做一份起點草稿（只是起點，貼文評分不會讀劇本）
  const seed = post && !original ? postDraft(source) : null;
  const noText = (!original && !seed) || v.input.mode === "price" || (v.input.mode === "ab" && v.input.abKind === "商品價格");
  const multi = v.input.variants.length > 1;
  const rw = useMemo(() => (noText || !original ? null : ruleRewrite(input, variant, x)), [noText, original, input, variant, x]);
  const clean = !noText && !!original && !issuesOf(input, variant, x).length; // 審查後沒有成立的問題
  const [base, setBase] = useState<Base>(() => (rw ? { text: rw.text, how: "rule", changes: rw.changes } : seed ? { text: seed, how: "draft", changes: [] } : { text: original, how: "none", changes: [] }));
  const [draft, setDraft] = useState(base.text);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [paste, setPaste] = useState("");
  const running = useRef(false), request = useRef({ id: "", body: "" }), top = useRef<HTMLElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, []); // 一按就把草稿帶到畫面上
  const edited = draft !== base.text, changed = !!draft.trim() && draft.trim() !== original;
  const how = base.how === "rule" ? (edited ? "規則改稿＋手動修改" : "規則改稿") : base.how === "chatgpt" ? (edited ? "ChatGPT 改稿（手動貼回）＋手動修改" : "ChatGPT 改稿（手動貼回）") : base.how === "draft" ? (edited ? "規則草稿（依劇本）＋手動修改" : "規則草稿（依劇本）") : "手動修改";
  // 手動改過的內容：離開、取消、重新產生前都要先問
  useEffect(() => { setDirty(edited); }, [edited, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);
  useEffect(() => {
    if (!edited) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [edited]);

  const head = <h4 className="text-sm font-black">原版 V{v.no}{multi ? `・${variant.label}` : ""}{post ? "・社群貼文" : ""} → {seed ? "貼文草稿" : "改善草稿"}</h4>;
  if (noText) return (
    <section ref={top} className={`${box} p-4 sm:p-5 space-y-3 border-brand-orange text-xs sm:text-sm font-semibold text-brand-dark scroll-mt-24`} aria-label="改善草稿">
      {head}
      <p role="status" className="font-black">補上原文後可產生改稿</p>
      <p className="text-brand-muted">{original ? "這是價格比較，系統不會自動改價格。" : post ? "這個版本沒有社群貼文，也沒有劇本可以參考。" : "這個版本沒有文字（只有總分、價格或附件），系統不會憑空寫內容。"}</p>
      <div className="flex flex-col sm:flex-row gap-2"><button type="button" className={primary} onClick={onAddText}>補上原文</button><button type="button" className={btn} onClick={onClose}>取消</button></div>
    </section>
  );

  const diff = diffSentences(original, draft, domain);
  const before = versionFacts(input, variant).textSecs, after = versionFacts(input, { ...variant, text: draft, files: [] }).textSecs;
  const prompt = buildRewritePrompt(input, at, v.no, x);
  const copy = async (text: string, ok: string) => { try { await navigator.clipboard.writeText(text); setMsg(ok); } catch { setMsg("瀏覽器不允許自動複製，請直接從文字框選取複製。"); } };
  const apply = async () => {
    if (running.current || !changed) return; // 連點只送一次；伺服器另外用編號與內容指紋擋重複
    running.current = true;
    setBusy(true);
    setErr("");
    setMsg("");
    // 只換選定的這一欄：改貼文就只動貼文，劇本與影片原樣；改劇本時影片檔對應的是舊文字，不帶到新版本
    const next = { ...v.input, auto: false, name: p.name, plan: full ? "full" as const : v.input.plan, variants: v.input.variants.map((y, n) => (n !== k ? y : post ? { ...y, post: draft.trim() } : { ...y, text: draft.trim(), files: y.files.filter((f) => f.kind !== "video") })) };
    const body = JSON.stringify(next);
    if (request.current.body !== body) request.current = { id: crypto.randomUUID(), body };
    try {
      const done = await runAnalyze({ requestId: request.current.id, parentId: p.id, input: next, from: { version: v.no, label: multi ? variant.label : "", how, field: post ? "社群貼文" : v.input.mode === "video" ? "劇本" : "" } }, () => {});
      const j = await call(`?id=${p.id}`);
      setDirty(false);
      onApplied(j.project, done.version ?? j.project.versions.length, !!done.reused);
    } catch (e) { setErr(`重測沒有完成：${(e as Error).message}。草稿還在，可以再按一次。`); }
    running.current = false;
    setBusy(false);
  };
  const take = (b: Base) => { setBase(b); setDraft(b.text); setErr(""); };
  const importPaste = () => {
    try {
      const got = parseRewrite(paste, input, at, v.no);
      guard(() => { take({ text: got.text, how: "chatgpt", changes: got.changes }); setPaste(""); setMsg("已放入 ChatGPT 的改稿，還沒有套用。"); });
    } catch (e) { setErr((e as Error).message); }
  };
  const orig = <Marked text={original} hit={diff.removed} video={video} />;

  return (
    <section ref={top} className={`${box} p-4 sm:p-5 space-y-3 border-brand-orange text-xs sm:text-sm font-semibold text-brand-dark scroll-mt-24`} aria-label="改善草稿">
      <div className="flex flex-wrap items-center gap-2">{head}<span className="rounded-lg border border-brand-dark px-2 py-0.5 text-[11px] font-black">{base.how === "none" && !edited ? "尚未改動" : how}</span></div>
      {rw ? (
        <div className="space-y-1">
          <p>處理的問題：<b>{rw.dim}</b>｜{rw.basis}{rw.roast && `（毒舌審查「${rw.roast}」也提到）`}</p>
          {rw.skipped && <p className="text-brand-muted">{rw.skipped}</p>}
        </div>
      ) : seed ? <p role="status" className="rounded-xl bg-sky-50 border border-sky-200 p-3 font-bold text-sky-800">這是依劇本做的起點：取劇本第一句，加一句固定的提問。請改成你自己的口吻。貼文評分只會讀貼文，不會讀劇本；套用後劇本的分數不變。</p> : <p role="status" className="rounded-xl bg-amber-50 border border-amber-200 p-3 font-black text-amber-800">{clean ? KEEP : "這次沒有可安全自動修改的句子。"}<span className="block font-semibold">{clean ? "審查後沒有成立的問題，所以不會為了改而改。" : ""}規則改稿只會刪掉或搬動已有的句子，不會替你寫新的。你可以直接在下面修改，或用 ChatGPT 改稿（要自己貼過去再貼回來）。</span></p>}

      <div className="grid md:grid-cols-2 gap-3">
        <div className="md:order-2 space-y-1">
          <label className="block font-black">{seed ? "貼文草稿" : "改善草稿"}（可直接修改）
            <textarea aria-label={seed ? "貼文草稿" : "改善草稿"} rows={Math.min(12, Math.max(4, draft.split("\n").length + 2))} maxLength={8000} disabled={busy} className={`${field} mt-1 font-semibold`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          {video && before !== null && <p className="text-brand-muted">文字估計：原文約 {before} 秒 → 改稿約 {after ?? "—"} 秒。{v.input.series === "鳥有歪理" && after !== null && (after < 5 || after > 10) ? "不在 5～10 秒的目標內，實際長度請以成片為準。" : "這是依字數估的，不是量出來的。"}</p>}
        </div>
        <div className="md:order-1">
          {seed ? <><p className="font-black">參考的劇本（不會被修改）</p><div className="rounded-xl bg-gray-50 border border-gray-200 p-3 whitespace-pre-wrap break-words">{source.text}</div></> : <>
            <details className="md:hidden"><summary className="cursor-pointer font-black min-h-[36px]">看原文 V{v.no}</summary>{orig}</details>
            <div className="hidden md:block space-y-1"><p className="font-black">原文 V{v.no}</p>{orig}</div>
          </>}
        </div>
      </div>

      <div>
        <p className="font-black">改了哪裡</p>
        {seed && !edited ? <p className="text-brand-muted">新增一則貼文（原本沒有）。</p> : !changed ? <p className="text-brand-muted">和原文相同，還沒有改動。</p> : (
          <ul className="list-disc pl-5 space-y-0.5">
            {!edited && base.changes.map((c, n) => <li key={n}>{c.to === "刪除" ? "刪除" : c.to === "移到第一句" ? "搬移" : "修改"}：「{c.from}」{c.to !== "刪除" && c.to !== "移到第一句" && c.to && ` → 「${c.to}」`}{c.to === "移到第一句" && " → 移到第一句"}{c.why && `　原因：${c.why}`}</li>)}
            {(edited || !base.changes.length) && diff.removed.map((s, n) => <li key={`r${n}`}>刪除或改掉：「{s}」</li>)}
            {(edited || !base.changes.length) && diff.added.map((s, n) => <li key={`a${n}`}>新增或改成：「{s}」</li>)}
            {(edited || !base.changes.length) && diff.moved && <li>句子順序調整</li>}
            {edited && <li>以上包含你的手動修改</li>}
          </ul>
        )}
        {base.how === "chatgpt" && <p className="text-brand-muted">改稿與說明來自你貼回的 ChatGPT 回覆，系統只核對了版本與不能改的資訊。</p>}
      </div>
      {video && variant.files.some((f) => f.kind === "video") && <p className="rounded-xl bg-gray-50 border border-gray-200 p-3">這裡改的是文字，影片檔沒有被修改，也不會帶到新版本。{rw && !edited && rw.changes[0]?.to === "刪除" ? `剪輯建議：把開頭「${rw.changes[0].from}」這一段剪掉。` : "成片請依改稿重新剪輯。"}原本的成片評估、發布影片和實績都留在 V{v.no}。</p>}
      {multi && <p className="text-brand-muted">只會改「{variant.label}」這一版，其他版本原樣帶到新版本。</p>}
      {post && <p className="text-brand-muted">只會改社群貼文。劇本、影片、受眾都原樣帶到新版本；劇本用同樣的條件重算，分數不會因為貼文改變。</p>}

      {v.input.plan === "quick" && v.input.mode !== "roast" && (
        <fieldset disabled={busy} className="rounded-xl border border-brand-border p-3 space-y-1">
          <legend className="px-1 font-black">原版是快速市調（100 人）</legend>
          <label className="flex items-center gap-2 min-h-[36px]"><input type="radio" name="improve-plan" className="w-5 h-5" checked={!full} onChange={() => setFull(false)} />沿用快速 100 人（可以和原版直接比較）</label>
          <label className="flex items-center gap-2 min-h-[36px]"><input type="radio" name="improve-plan" className="w-5 h-5" checked={full} onChange={() => setFull(true)} />改用完整 1,000 人（條件不同，兩版只並列、不判勝負）</label>
        </fieldset>
      )}
      <p className="text-brand-muted">產生草稿不計分、不建立版本。按「套用並重測」才會用同樣的受眾與規則重測，建立下一個版本；分數可能持平或退步。</p>
      {msg && <p role="status" className="rounded-xl bg-sky-50 border border-sky-200 p-2 font-bold text-sky-800">{msg}</p>}
      {err && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-2 font-bold text-rose-700">{err}</p>}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
        <button type="button" className={primary} disabled={!changed || busy} onClick={apply}>{busy ? "重測中…" : "套用並重測"}</button>
        <button type="button" className={btn} disabled={!draft.trim()} onClick={() => copy(draft, "已複製改稿。")}>複製改稿</button>
        {(edited || base.how === "chatgpt") && <button type="button" className={btn} disabled={busy} onClick={() => guard(() => take(rw ? { text: rw.text, how: "rule", changes: rw.changes } : seed ? { text: seed, how: "draft", changes: [] } : { text: original, how: "none", changes: [] }))}>{rw ? "重新產生規則改稿" : seed ? "還原成規則草稿" : "還原成原文"}</button>}
        <button type="button" className={btn} disabled={busy} onClick={() => guard(onClose)}>取消</button>
      </div>

      {!seed && <details open={!rw}>
        <summary className="cursor-pointer font-black min-h-[36px]">用 ChatGPT 改稿（要自己貼過去、再貼回來）</summary>
        <div className="space-y-2 pt-2">
          <p className="text-brand-muted">這不是系統產生的改稿：系統不會自動傳送任何內容或附件，也沒有費用。貼回後會核對版本、長度，以及數字、連結、角色、標籤等不能改的資訊。</p>
          <button type="button" className={btn} onClick={() => copy(prompt, "已複製 ChatGPT 改稿指令。貼到 ChatGPT 後，把整段回覆貼回下面。")}>複製 ChatGPT 改稿指令</button>
          <details><summary className="cursor-pointer text-brand-muted">查看指令內容</summary><textarea readOnly rows={6} aria-label="改稿指令" className={`${field} font-mono !text-[11px]`} value={prompt} /></details>
          <textarea rows={4} aria-label="貼回改稿" placeholder="貼上 ChatGPT 的完整回覆（JSON）" className={field} value={paste} onChange={(e) => setPaste(e.target.value)} />
          <button type="button" className={btn} disabled={!paste.trim() || busy} onClick={importPaste}>貼回改稿</button>
        </div>
      </details>}
    </section>
  );
}
