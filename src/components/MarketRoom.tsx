"use client";

// AI 市調室：新增市調／歷史紀錄／成效驗證。進階設定收在右上角。
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { upload } from "@vercel/blob/client";
import { getAdminKey } from "@/components/AdminGate";
import MarketHistory from "@/components/MarketHistory";
import MarketReport from "@/components/MarketReport";
import MarketSettings from "@/components/MarketSettings";
import MarketVerify from "@/components/MarketVerify";
import { AB_KINDS, DISCLAIMER, domainOf, emptyVariant, episodeFrom, mainResult, mixedText, MODES, MODE_LABEL, productType, SERIES, seriesFrom, STAGES, stripTitle, visualKind, type FileRef, type IndexRow, type Input, type Mode, type Project, type Variant } from "@/lib/market";
import { ACCEPT, DIRECT_MAX, extOf, FILE_TYPES, sizeError } from "@/lib/marketFiles";
import type { Advice, Video } from "@/lib/marketVerify";
import { GENERAL, MATCH_LABEL, PRECISE_SIZE, SEGMENTS, suggestSegments, type Match } from "@/lib/personas";
import type { EpisodeRow } from "@/lib/socialAnalytics";

export const box = "bg-white rounded-3xl border border-brand-border shadow-sm min-w-0";
export const field = "w-full min-h-[44px] rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-brand-dark focus:border-brand-orange focus:outline-none";
export const btn = "min-h-[44px] px-4 rounded-xl text-xs font-bold bg-white hover:bg-gray-50 border border-gray-300 text-brand-dark disabled:opacity-50";
export const primary = "min-h-[48px] px-6 rounded-full text-sm font-extrabold text-white bg-brand-orange hover:bg-brand-orange-hover shadow-sm disabled:opacity-50";
export const tw = (iso: string) => new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const API = "/api/admin/market";
export async function call(url: string, body?: object) {
  const res = await fetch(API + url, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", "x-admin-key": getAdminKey() }, body: body && JSON.stringify(body), cache: "no-store" });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
  return j;
}
export async function download(url: string, name: string) {
  const res = await fetch(API + url, { headers: { "x-admin-key": getAdminKey() }, cache: "no-store" });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "匯出失敗");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob());
  a.download = name.replace(/[\\/:*?"<>|]/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** 送出市調並讀取逐步回報（新增市調與「套用並重測」共用）。同一個 requestId 重送不會重複建立 */
export async function runAnalyze(body: object, onStage: (stage: string) => void): Promise<{ id: string; reused?: boolean; version?: number }> {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-key": getAdminKey() }, body: JSON.stringify({ action: "analyze", ...body }) }).catch(() => { throw new Error("連線失敗，請確認網路後再按一次（不會重複建立）"); });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "", done: { id: string; reused?: boolean; version?: number } | null = null;
  for (;;) {
    const { value, done: end } = await reader.read().catch(() => { throw new Error("連線中斷，請再按一次（不會重複建立）"); });
    buf += value ?? "";
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines.filter(Boolean)) {
      const m = JSON.parse(l);
      if (m.error) throw new Error(m.error);
      if (m.stage) onStage(m.stage);
      if (m.done) done = m;
    }
    if (end) break;
  }
  if (!done) throw new Error("連線中斷，請再按一次（不會重複建立）");
  return done;
}

export interface Home {
  rows: IndexRow[]; settings: { thresholds: [number, number, number]; daily: number; monthly: number }; log: { at: string; what: string }[]; advice: Advice[]; costs: { at: string; what: string; usd: number }[];
  imports: { at: string; name: string; personas: number; pilots: number; diffs: string[] }[];
  personas: { version: string; source: string; total: number; counts: Record<string, number>; strict: Record<string, number>; diff: string[] };
  videos: Video[]; platformError: string; dir: string;
}

/** 私人素材要帶密碼才能讀，所以先抓回來再顯示 */
export function PrivateMedia({ file, className }: { file: Pick<FileRef, "path" | "name" | "kind">; className?: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let made = "", gone = false;
    if (file.kind === "doc") return;
    fetch(`${API}/files?path=${encodeURIComponent(file.path)}`, { headers: { "x-admin-key": getAdminKey() } })
      .then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && !gone) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => {});
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [file.path, file.kind]);
  const c = className ?? "w-20 h-20";
  if (!url) return <span className={`${c} rounded-xl bg-gray-100 flex items-center justify-center text-xl shrink-0`} aria-hidden>{file.kind === "image" ? "🖼️" : file.kind === "video" ? "🎬" : "📄"}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return file.kind === "image" ? <img src={url} alt={file.name} className={`${c} rounded-xl object-cover border border-brand-border shrink-0`} /> : <video src={url} controls className={`${c} rounded-xl bg-black shrink-0`} aria-label={file.name} />;
}

const videoSeconds = (f: File) => new Promise<number | null>((done) => {
  const v = document.createElement("video"), u = URL.createObjectURL(f);
  const end = (n: number | null) => { URL.revokeObjectURL(u); done(n); };
  v.preload = "metadata";
  v.onloadedmetadata = () => end(Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null);
  v.onerror = () => end(null);
  setTimeout(() => end(null), 8000);
  v.src = u;
});

export async function sendFile(f: File, dir: string): Promise<FileRef & { text: string }> {
  const err = sizeError(f.name, f.size);
  if (err) throw new Error(err);
  const ext = extOf(f.name), type = FILE_TYPES[ext];
  const seconds = type.kind === "video" ? await videoSeconds(f) : null;
  const headers = { "x-admin-key": getAdminKey() };
  let res: Response;
  if (f.size <= DIRECT_MAX) res = await fetch(`${API}/files`, { method: "POST", headers: { ...headers, "x-file-name": encodeURIComponent(f.name), "Content-Type": "application/octet-stream" }, body: f });
  else {
    const path = `${dir}/files/${crypto.randomUUID()}.${ext}`;
    await upload(path, f, { access: "private", handleUploadUrl: `${API}/files`, headers, contentType: type.mime }).catch(() => { throw new Error(`「${f.name}」上傳失敗，請再試一次`); });
    res = await fetch(`${API}/files`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ verify: path }) });
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || "上傳失敗");
  return { path: j.path, name: f.name, kind: j.kind, size: j.size, seconds, note: j.note, text: j.text };
}

function VariantEditor({ dir, v, set, textLabel, placeholder, price, onError, only }: { dir: string; v: Variant; set: (f: (v: Variant) => Variant) => void; textLabel: string; placeholder: string; price?: boolean; onError: (s: string) => void; only: boolean }) {
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const add = async (files: File[]) => {
    if (!files.length || busy) return;
    setBusy(true);
    onError("");
    for (const f of files.slice(0, 6 - v.files.length)) {
      try {
        const { text, ...ref } = await sendFile(f, dir);
        set((x) => ({ ...x, files: [...x.files, ref], text: text ? [x.text, text].filter(Boolean).join("\n").slice(0, 8000) : x.text }));
      } catch (e) { onError((e as Error).message); }
    }
    setBusy(false);
  };
  return (
    <div
      className={`space-y-2 rounded-2xl ${over ? "ring-2 ring-brand-orange" : ""} ${only ? "" : "border border-brand-border p-3"}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}
      onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); add(f.map((x) => (x.name ? x : new File([x], `貼上圖片.${x.type.split("/")[1] || "png"}`, { type: x.type })))); } }}
    >
      {!only && <input aria-label="版本名稱" maxLength={30} className={`${field} !min-h-[40px] font-extrabold`} value={v.label} onChange={(e) => set((x) => ({ ...x, label: e.target.value }))} />}
      {price && <label className="block text-xs font-bold text-brand-muted">售價（NT$）<input type="number" inputMode="numeric" min={1} className={field} value={v.price ?? ""} onChange={(e) => set((x) => ({ ...x, price: e.target.value === "" ? null : Number(e.target.value) }))} /></label>}
      <>
          <label className="block text-xs font-bold text-brand-muted">{textLabel}
            <textarea rows={only ? 6 : 4} maxLength={8000} placeholder={placeholder} className={`${field} mt-1`} value={v.text} onChange={(e) => set((x) => ({ ...x, text: e.target.value }))} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btn} disabled={busy || v.files.length >= 6} onClick={() => pick.current?.click()}>{busy ? "上傳中…" : "＋ 上傳檔案"}</button>
            <span className="text-[11px] font-semibold text-brand-muted">可拖曳或直接貼上圖片。圖片、影片、TXT、PDF、CSV、Excel</span>
            <input ref={pick} type="file" multiple accept={ACCEPT} className="hidden" aria-label="選擇檔案" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
          </div>
          {v.files.map((f) => (
            <div key={f.path} className="flex items-center gap-3 rounded-xl bg-gray-50 border border-gray-200 p-2">
              <PrivateMedia file={f} className={f.kind === "video" ? "w-28 h-20" : "w-16 h-16"} />
              <div className="min-w-0 flex-1 text-xs font-semibold">
                <p className="font-bold text-brand-dark truncate">{f.name}</p>
                <p className="text-brand-muted">{(f.size / 1024 / 1024).toFixed(2)} MB{f.kind === "video" ? `｜片長 ${f.seconds ? `${f.seconds} 秒` : "無法讀取"}` : ""}</p>
                {f.note && <p className="text-amber-700">{f.note}</p>}
              </div>
              <button type="button" className={btn} onClick={() => set((x) => ({ ...x, files: x.files.filter((y) => y.path !== f.path) }))}>移除</button>
            </div>
          ))}
      </>
    </div>
  );
}

const blankInput = (mode: Mode): Input => ({
  mode, name: "", series: "", episode: "", abKind: AB_KINDS[0][0], roastKind: "video", productName: "", size: "", material: "", leadTime: "", cost: null, seconds: null,
  variants: mode === "ab" ? [emptyVariant("版本 A"), emptyVariant("版本 B")] : mode === "price" ? [emptyVariant("價格 1"), emptyVariant("價格 2")] : [emptyVariant(MODE_LABEL[mode])], plan: "full", segments: [GENERAL], auto: true, split: false, sampling: "general", match: "any",
});
/** 這份草稿實際會用的受眾設定。受眾建議只看劇本（沒有劇本才看貼文），新增貼文不會讓受眾跳掉 */
function audienceOf(i: Input) {
  const domain = domainOf(i), precise = i.sampling === "precise" && i.mode !== "roast";
  const text = `${i.name} ${i.productName} ${i.variants.map((v) => `${v.text || v.post || ""} ${v.files.map((f) => f.name).join(" ")}`).join(" ")}`;
  const segments = i.auto && !precise ? suggestSegments(text, domain) : i.segments;
  return { precise, segments, match: (i.match ?? "any") as Match, query: `?view=audience&segments=${encodeURIComponent(segments.join(","))}&match=${i.match ?? "any"}&mode=${precise ? "precise" : "general"}` };
}
interface Audience { total: number; eligible: number; strict: number; precise: { keep: number; add: number; missing: number; reason: string } | null }
export type Draft = { input: Input; parent?: { id: string; next: number; want: number }; focus?: "post" };
/** 新的市調（新增、複製、另存）從 1,000 人開始；重測沿用原版的人數，方便前後比較 */
const anew = (input: Input): Input => ({ ...input, plan: "full" });
const parentOf = (p: Project) => ({ id: p.id, next: p.versions.length + 1, want: mainResult(p.versions[p.versions.length - 1]).want });

function NewSurvey({ home, draft, setDraft, onDone }: { home: Home; draft: Draft | null; setDraft: Dispatch<SetStateAction<Draft | null>>; onDone: (id: string, note: string) => void }) {
  const [stage, setStage] = useState(-1);
  const [error, setError] = useState("");
  const [named, setNamed] = useState(!!draft?.input.name);
  const running = useRef(false);
  const request = useRef({ id: "", body: "" });
  const i = draft?.input;
  const set = (patch: Partial<Input>) => setDraft((d) => d && { ...d, input: { ...d.input, ...patch } });
  // 勾選受眾後立刻向後端問符合人數（和實際分析同一套邏輯）
  const query = i ? audienceOf(i).query : "";
  const [aud, setAud] = useState<{ query: string; data: Audience } | null>(null);
  useEffect(() => {
    if (!query) return;
    let off = false;
    const t = setTimeout(() => call(query).then((data) => { if (!off) setAud({ query, data }); }).catch(() => {}), 200);
    return () => { off = true; clearTimeout(t); };
  }, [query]);

  if (!i) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        {MODES.map(([key, label, sub, icon], n) => (
          <button key={key} type="button" onClick={() => { setNamed(false); setDraft({ input: blankInput(key) }); }} className={`${box} p-4 sm:p-6 text-left hover:border-brand-orange focus:outline-2 focus:outline-brand-orange transition-colors`}>
            <span className="flex items-center justify-between"><span className="text-3xl" aria-hidden>{icon}</span><span className="text-xs font-black text-brand-orange">0{n + 1}</span></span>
            <span className="block mt-3 text-base sm:text-lg font-black text-brand-dark">{label}</span>
            <span className="block mt-1 text-xs font-semibold text-brand-muted">{sub}</span>
          </button>
        ))}
      </div>
    );
  }

  const domain = domainOf(i);
  const all = `${i.name} ${i.productName} ${i.variants.map((v) => `${v.text} ${v.files.map((f) => f.name).join(" ")}`).join(" ")}`;
  const series = i.series || seriesFrom(all), episode = i.episode || episodeFrom(all);
  const { precise, segments, match } = audienceOf(i), targets = segments.filter((x) => x !== GENERAL);
  const a = aud?.query === query ? aud.data : null; // 條件改了、新的人數還沒回來時先不顯示舊數字
  const blocked = precise ? !targets.length || (!!a?.precise && a.precise.keep + a.precise.add === 0) : a?.eligible === 0;
  const postOnly = i.mode === "video" && !i.variants[0].text.trim() && !i.variants[0].files.length && !!(i.variants[0].post ?? "").trim();
  const first = (i.productName || stripTitle(i.variants[0].text).split("\n").find((x) => x.trim()) || (i.variants[0].post ?? "").split("\n").find((x) => x.trim()) || i.variants[0].files[0]?.name || "").trim().slice(0, 20);
  const autoName = [MODE_LABEL[i.mode].replace("市調", ""), series, episode, first].filter(Boolean).join(" ").slice(0, 60);
  const name = named ? i.name : autoName;
  const isPrice = i.mode === "price", abPrice = i.mode === "ab" && i.abKind === "商品價格";
  const needProduct = i.mode === "product" || isPrice || domain === "product";
  // 上傳是非同步的：以最新草稿更新，避免蓋掉上傳期間輸入的文字
  const setV = (n: number) => (f: (v: Variant) => Variant) => setDraft((d) => d && { ...d, input: { ...d.input, variants: d.input.variants.map((v, k) => (k === n ? f(v) : v)) } });
  const list = i.variants;

  const start = async () => {
    if (running.current) return; // 連點只送一次；伺服器另外用內容指紋擋重複
    running.current = true;
    setError("");
    setStage(0);
    // 價格市調：說明與圖片共用第一組
    const variants = isPrice ? list.map((v) => ({ ...v, label: `NT$${(v.price ?? 0).toLocaleString()}`, text: list[0].text, files: list[0].files })) : abPrice ? list.map((v) => ({ ...v, text: list[0].text, files: list[0].files })) : list;
    // 同樣內容重試沿用同一個編號，內容改過才換新編號
    const input = { ...i, name, series, episode, segments, variants, sampling: precise ? "precise" as const : "general" as const, plan: precise ? "full" as const : i.plan, match }, body = JSON.stringify(input);
    if (request.current.body !== body) request.current = { id: crypto.randomUUID(), body };
    try {
      const done = await runAnalyze({ requestId: request.current.id, parentId: draft!.parent?.id, input }, (st) => setStage(STAGES.indexOf(st as (typeof STAGES)[number]) + 1));
      request.current = { id: "", body: "" };
      onDone(done.id, done.reused ? "內容與條件完全相同，直接開啟既有結果，沒有重複分析。" : "");
    } catch (e) { setError((e as Error).message); setStage(-1); }
    running.current = false;
  };

  const TEXT: Record<string, [string, string]> = {
    video: ["劇本、對白或逐字稿", "例：\nJOJO：退一步海闊天空？\n結果同事把我的飯吃掉了！"], product: ["商品說明", "例：用你家毛孩的照片客製，附玻璃罩，完成前提供確認圖"], copy: [i.mode === "ab" && i.abKind === "短影音標題" ? "標題" : "文案內容", "直接貼上要發布的文字"],
  };
  const [textLabel, placeholder] = TEXT[domain];
  const busy = stage >= 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-black text-brand-dark">{MODES.find((m) => m[0] === i.mode)![3]} {MODE_LABEL[i.mode]}{draft!.parent ? `｜修改後重新測試（將建立 V${draft!.parent.next}，原本版本保留）` : ""}</h3>
        <button type="button" className={btn} disabled={busy} onClick={() => { setDraft(null); }}>← 換一種市調</button>
      </div>
      {draft!.parent && i.plan === "quick" && i.mode !== "roast" && <p className="rounded-2xl bg-sky-50 border border-sky-200 p-3 text-xs font-bold text-sky-800">沿用原版的快速市調（100 人），方便前後比較。要改成 1,000 人，請在「更多選項」選標準市調；人數不同時，兩版只並列、不判定高下。</p>}

      <fieldset disabled={busy} className={`${box} p-4 sm:p-6 space-y-4`}>
        {!draft!.parent && (
          <details>
            <summary className="cursor-pointer text-xs font-bold text-brand-muted">從既有影片或市調帶入（選填）</summary>
            <div className="grid sm:grid-cols-2 gap-3 pt-3">
              {domain !== "product" && (
                <label className="text-xs font-bold text-brand-muted">既有影片
                  <select className={field} value="" onChange={(e) => {
                    const v = home.videos.find((x) => x.key === e.target.value);
                    if (!v) return;
                    set({ series: SERIES.find((s) => s === v.series) ?? "", episode: v.episode, ...(domain === "copy" && list.length === 1 && !list[0].text ? { variants: [{ ...list[0], text: v.title }] } : {}) });
                    setError(domain === "video" ? "已帶入系列與集數。平台只提供貼文文案，沒有劇本或影片內容，請貼上劇本。這支影片已發布，結果不能當成發布前預測。" : "已帶入貼文文案。");
                  }}>
                    <option value="">{home.videos.length ? "選擇影片" : "目前沒有可選的影片"}</option>
                    {home.videos.slice(0, 200).map((v) => <option key={v.key} value={v.key}>{v.platform} {tw(v.at).split(" ")[0]} {v.episode} {v.title.slice(0, 24) || "（無文案）"}</option>)}
                  </select>
                </label>
              )}
              <label className="text-xs font-bold text-brand-muted">複製既有市調
                <select className={field} value="" onChange={(e) => call(`?id=${e.target.value}`).then(({ project }: { project: Project }) => { setNamed(true); const x = project.versions[project.versions.length - 1].input; setDraft({ input: anew({ ...x, name: `${project.name}（複製）` }) }); }).catch((x) => setError(x.message))}>
                  <option value="">選擇市調紀錄</option>
                  {home.rows.filter((r) => !r.archived && !r.seed).map((r) => <option key={r.id} value={r.id}>{MODE_LABEL[r.mode]}｜{r.name}</option>)}
                </select>
              </label>
            </div>
          </details>
        )}

        {i.mode === "ab" && (
          <label className="block text-xs font-bold text-brand-muted">要比較什麼
            <select className={field} value={i.abKind} onChange={(e) => set({ abKind: e.target.value })}>{AB_KINDS.map((k) => <option key={k[0]}>{k[0]}</option>)}</select>
          </label>
        )}
        {i.mode === "roast" && (
          <div role="group" aria-label="要審查什麼" className="flex flex-wrap gap-2">
            {([["video", "短影音"], ["product", "商品"], ["copy", "文案"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={i.roastKind === k} onClick={() => set({ roastKind: k })} className={`${btn} ${i.roastKind === k ? "!bg-brand-dark !text-white" : ""}`}>{l}</button>)}
          </div>
        )}
        {visualKind(i) && <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-bold text-amber-800">規則檢測看不懂圖片與影片畫面，只會評估你填的文字。要比較畫面，請先建立，再用結果頁的「複製 ChatGPT 分析指令」。</p>}

        {needProduct && (
          <label className="block text-xs font-bold text-brand-muted">商品名稱{i.mode === "product" || isPrice ? "（必填）" : ""}
            <input className={field} maxLength={80} placeholder="例：寵物客製公仔" value={i.productName} onChange={(e) => set({ productName: e.target.value })} />
            {productType(i.productName) && <span className="text-emerald-700">✓ 辨識為：{productType(i.productName)}</span>}
          </label>
        )}

        {isPrice || abPrice ? (
          <>
            <VariantEditor dir={home.dir} only v={list[0]} set={setV(0)} textLabel="商品說明" placeholder={TEXT.product[1]} onError={setError} />
            <div>
              <p className="text-xs font-bold text-brand-muted mb-1">要比較的售價（NT$）</p>
              <p className="text-xs text-brand-muted mb-2">同一件商品，你考慮賣多少錢就填幾個價格：一格一個，最少 {i.mode === "ab" ? 2 : 1} 個、最多 {i.mode === "ab" ? 4 : 6} 個，不能重複。出現的格子都要填，用不到的按 ✕ 移除。結果會比較哪個價格的「模擬接受度 × 售價」最高（有填成本就比毛利），不是實際成交預測。</p>
              <div className="flex flex-wrap gap-2">
                {list.map((v, n) => (
                  <span key={n} className="inline-flex items-center gap-1">
                    <input type="number" inputMode="numeric" min={1} aria-label={`售價 ${n + 1}`} placeholder={`例：${[299, 399, 499, 599, 699, 799][n]}`} className={`${field} !w-28`} value={v.price ?? ""} onChange={(e) => setV(n)((x) => ({ ...x, price: e.target.value === "" ? null : Number(e.target.value) }))} />
                    {n > (i.mode === "ab" ? 1 : 0) && <button type="button" aria-label={`移除售價 ${n + 1}`} className="min-w-[36px] min-h-[44px] text-brand-muted" onClick={() => set({ variants: list.filter((_, k) => k !== n) })}>✕</button>}
                  </span>
                ))}
                {list.length < (i.mode === "ab" ? 4 : 6) && <button type="button" className={btn} onClick={() => set({ variants: [...list, emptyVariant(i.mode === "ab" ? `版本 ${"ABCD"[list.length]}` : `價格 ${list.length + 1}`)] })}>＋ 加一個價格</button>}
              </div>
            </div>
          </>
        ) : (
          <div className={list.length > 1 ? "grid md:grid-cols-2 gap-3" : ""}>
            {list.map((v, n) => (
              <div key={n} className="space-y-1">
                <VariantEditor dir={home.dir} only={i.mode !== "ab"} v={v} set={setV(n)} textLabel={textLabel} placeholder={placeholder} price={i.mode === "product" || (i.mode === "roast" && domain === "product")} onError={setError} />
                {list.length > 2 && <button type="button" className="text-xs font-bold text-brand-muted underline min-h-[36px]" onClick={() => set({ variants: list.filter((_, k) => k !== n) })}>移除這個版本</button>}
              </div>
            ))}
          </div>
        )}
        {i.mode === "video" && (
          <div className="space-y-2">
            <label className="block text-xs font-bold text-brand-muted">社群貼文（選填；和劇本分開評分，互不影響）
              <textarea rows={3} maxLength={3000} autoFocus={draft?.focus === "post"} onFocus={draft?.focus === "post" ? (e) => e.target.scrollIntoView({ block: "center" }) : undefined} placeholder="要發在 FB／IG 的貼文文字。沒有可以先不填。" className={`${field} mt-1`} value={list[0].post ?? ""} onChange={(e) => setV(0)((x) => ({ ...x, post: e.target.value }))} />
            </label>
            {postOnly && <p role="status" className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-xs font-bold text-sky-800">只填了社群貼文：會直接用社群文案市調評估，不會產生劇本分數。</p>}
            {mixedText(list[0].text) && <p role="status" className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-bold text-amber-800">劇本欄裡有 Hashtag、「貼文：」或呼籲（按讚、追蹤、分享、下集）。這些在劇本評分不加分也不扣分；如果是貼文內容，請自己移到社群貼文欄。系統不會自動拆開或合併。</p>}
          </div>
        )}
        {i.mode === "ab" && !abPrice && list.length < 4 && <button type="button" className={btn} onClick={() => set({ variants: [...list, emptyVariant(`版本 ${"ABCD"[list.length]}`)] })}>＋ 加一個版本</button>}

        {domain !== "product" && (
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-bold text-brand-muted">系列{!i.series && series ? "（自動辨識）" : ""}
              <select className={field} value={series} onChange={(e) => set({ series: e.target.value })}><option value="">未指定</option>{SERIES.map((s) => <option key={s}>{s}</option>)}</select>
            </label>
            <label className="text-xs font-bold text-brand-muted">集數{!i.episode && episode ? "（自動辨識）" : ""}
              <input className={field} maxLength={10} placeholder="EP05 或 B06" value={episode} onChange={(e) => set({ episode: e.target.value })} />
            </label>
          </div>
        )}

        <label className="block text-xs font-bold text-brand-muted">市調名稱（自動產生，可修改）
          <input className={field} maxLength={80} value={name} onChange={(e) => { setNamed(true); set({ name: e.target.value }); }} />
        </label>

        <fieldset className="rounded-2xl border border-brand-border p-3 space-y-3">
          <legend className="px-1 text-xs font-black text-brand-dark">受眾與抽樣方式</legend>
          {i.mode !== "roast" && (
            <div role="radiogroup" aria-label="抽樣方式" className="grid sm:grid-cols-2 gap-2">
              <label className={`flex gap-2 rounded-2xl border p-3 cursor-pointer ${!precise ? "border-brand-orange bg-brand-peach-light" : "border-gray-300 bg-white"}`}><input type="radio" name="sampling" className="w-5 h-5 mt-0.5 shrink-0" checked={!precise} onChange={() => set({ sampling: "general" })} /><span><span className="block text-sm font-black text-brand-dark">一般市調</span><span className="text-xs font-semibold text-brand-muted">從原有 {a ? a.total.toLocaleString() : "1,000"} 人中篩選，用所有符合的人，不補人</span></span></label>
              <label className={`flex gap-2 rounded-2xl border p-3 cursor-pointer ${precise ? "border-brand-orange bg-brand-peach-light" : "border-gray-300 bg-white"}`}><input type="radio" name="sampling" className="w-5 h-5 mt-0.5 shrink-0" checked={precise} onChange={() => set({ sampling: "precise", plan: "full", auto: false, segments: targets })} /><span><span className="block text-sm font-black text-brand-dark">精準市調</span><span className="text-xs font-semibold text-brand-muted">擴充人物庫，抽滿 {PRECISE_SIZE.toLocaleString()} 位符合者</span></span></label>
            </div>
          )}
          <div>
            <p className="text-xs font-bold text-brand-muted mb-2">目標受眾（可複選；數字是原有人物庫中符合的人數）</p>
            <div className="flex flex-wrap gap-2">
              {!precise && <button type="button" aria-pressed={i.auto} onClick={() => set({ auto: true })} className={`${btn} ${i.auto ? "!bg-brand-dark !text-white" : ""}`}>自動選擇</button>}
              {SEGMENTS.slice(precise ? 1 : 0).map(([s]) => { const on = segments.includes(s); return <button key={s} type="button" aria-pressed={on} onClick={() => { const next = i.auto && !precise ? [s] : on ? segments.filter((x) => x !== s) : [...segments.filter((x) => precise || (x !== GENERAL && s !== GENERAL)), s]; set({ auto: false, segments: next.length || precise ? next : [GENERAL] }); }} className={`${btn} ${on ? "!border-brand-orange !bg-brand-peach-light" : ""}`}>{on ? "✓ " : ""}{s} {(i.mode === "roast" ? home.personas.strict : home.personas.counts)[s] ?? 0}</button>; })}
            </div>
          </div>
          {targets.length > 1 && (
            <div role="radiogroup" aria-label="多個受眾怎麼算" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-bold text-brand-dark">
              <span>選了 {targets.length} 個受眾：</span>
              {(["any", "all"] as const).map((m) => <label key={m} className="flex items-center gap-2 min-h-[36px]"><input type="radio" name="match" className="w-5 h-5" checked={match === m} onChange={() => set({ match: m })} />{MATCH_LABEL[m]}</label>)}
            </div>
          )}
          <div role="status" aria-live="polite" className="text-xs font-bold space-y-1">
            {precise && !targets.length ? <p className="text-amber-800">⚠ 精準市調要先勾選目標受眾。</p> : !a ? <p className="text-brand-muted">計算符合人數中…</p> : precise && a.precise ? <>
              <p className="text-brand-dark">原庫符合 {a.precise.keep.toLocaleString()} 位，全部保留；預計再生成 {a.precise.add.toLocaleString()} 位符合條件的合成人物，主樣本共 {(a.precise.keep + a.precise.add).toLocaleString()} 位。</p>
              {a.precise.missing > 0 && <p className="text-amber-800">⚠ 湊不滿 {PRECISE_SIZE.toLocaleString()} 位，還缺 {a.precise.missing.toLocaleString()} 位：{a.precise.reason}。系統不會放寬條件；可以調整條件，或 <button type="button" className="underline" onClick={() => set({ sampling: "general" })}>改用一般市調</button>。</p>}
              <p className="text-brand-muted">擴充人物用固定種子生成，不寫回原庫；毒舌審查的 100 位另外計算。{DISCLAIMER}</p>
            </> : <>
              <p className="text-brand-dark">{i.mode === "roast" ? `符合的嚴格型受眾 ${a.strict.toLocaleString()} 位，最多抽 100 位。` : `符合 ${a.eligible.toLocaleString()} 位${i.plan === "quick" ? "，快速市調最多抽 100 位" : "，全部使用"}。`}{a.total !== 1000 && `（原有人物庫目前是 ${a.total.toLocaleString()} 位，不是 1,000 位）`}</p>
              {a.eligible === 0 && <p className="text-amber-800">⚠ 沒有符合的人，請調整條件。系統不會改抽全體，也不會給零分。</p>}
              {i.mode !== "roast" && a.eligible > 0 && a.eligible < PRECISE_SIZE && targets.length > 0 && <p className="text-brand-muted">不到 {PRECISE_SIZE.toLocaleString()} 位。要補滿可以 <button type="button" className="underline font-black text-brand-dark" onClick={() => set({ sampling: "precise", plan: "full", auto: false, segments: targets })}>改用精準市調</button>（已填的內容都會保留）。</p>}
            </>}
          </div>
        </fieldset>

        <details>
          <summary className="cursor-pointer text-xs font-bold text-brand-muted">更多選項：{i.mode === "roast" ? "100 位嚴格型受眾" : precise ? "精準市調 1,000 位＋毒舌審查 100 人" : i.plan === "quick" ? "快速 100 人（手動選擇）＋毒舌審查 100 人" : "1,000 人（預設）＋毒舌審查 100 人"}・{segments.join("、") || "尚未選受眾"}{i.auto && !precise ? "（自動選擇）" : ""}</summary>
          <div className="pt-3 space-y-4">
            {domain === "product" && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {([["size", "尺寸", "10cm"], ["material", "材質", "全彩石膏"], ["leadTime", "交期", "10 個工作天"]] as const).map(([k, l, ph]) => <label key={k} className="text-xs font-bold text-brand-muted">{l}<input className={field} maxLength={40} placeholder={ph} value={i[k]} onChange={(e) => set({ [k]: e.target.value })} /></label>)}
                <label className="text-xs font-bold text-brand-muted">成本（填了才算毛利）<input type="number" min={0} className={field} value={i.cost ?? ""} onChange={(e) => set({ cost: e.target.value === "" ? null : Number(e.target.value) })} /></label>
              </div>
            )}
            {domain === "video" && <label className="block text-xs font-bold text-brand-muted">預計片長（秒；不填就依字數估計）<input type="number" min={1} className={`${field} !w-40 block`} value={i.seconds ?? ""} onChange={(e) => set({ seconds: e.target.value === "" ? null : Number(e.target.value) })} /></label>}
            {i.mode !== "roast" && !precise && (
              <div role="group" aria-label="分析方式" className="grid sm:grid-cols-2 gap-2">
                {([["full", "標準市調（預設）", "1,000 位虛擬消費者，本地規則運算，免費"], ["quick", "快速市調", "只用 100 位；需要時才手動選"]] as const).map(([k, l, s]) => <button key={k} type="button" aria-pressed={i.plan === k} onClick={() => set({ plan: k })} className={`rounded-2xl border p-3 text-left ${i.plan === k ? "border-brand-orange bg-brand-peach-light" : "border-gray-300 bg-white"}`}><span className="block text-sm font-black text-brand-dark">{l}</span><span className="text-xs font-semibold text-brand-muted">{s}</span></button>)}
              </div>
            )}
            {i.mode === "ab" && <label className="flex items-center gap-2 text-xs font-bold text-brand-dark min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={i.split} onChange={(e) => set({ split: e.target.checked })} />隨機分組（預設是同一批人看所有版本，比較公平）</label>}
          </div>
        </details>
      </fieldset>

      {error && <p role="alert" className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-bold text-amber-800">{error}</p>}
      {busy && (
        <ol aria-live="polite" className={`${box} p-4 grid grid-cols-5 gap-1 text-center text-[11px] sm:text-xs font-bold`}>
          {STAGES.map((s, n) => <li key={s} className={n < stage ? "text-emerald-700" : n === stage ? "text-brand-orange" : "text-gray-400"}><span className="block text-lg" aria-hidden>{n < stage ? "✓" : n === stage ? "●" : "○"}</span>{s}</li>)}
        </ol>
      )}
      <div className="sticky bottom-3 z-10 flex flex-col sm:flex-row sm:items-center gap-2 rounded-3xl bg-white/95 border border-brand-border shadow-sm p-3">
        <button type="button" className={`${primary} w-full sm:w-auto`} disabled={busy || blocked} onClick={start}>{busy ? "分析中…" : "開始 AI 市調"}</button>
        <span className="text-[11px] font-semibold text-brand-muted text-center sm:text-left">{i.mode === "roast" ? "100 位嚴格型受眾" : precise ? "精準市調：1,000 位符合者（原庫＋合成）＋100 位毒舌審查" : `${i.plan === "quick" ? "100" : "1,000"} 位虛擬消費者＋100 位毒舌審查`}｜本地規則運算，預估費用 NT$0，不會呼叫付費 AI</span>
      </div>
    </div>
  );
}

const TABS = ["新增市調", "歷史紀錄", "成效驗證"] as const;
export default function MarketRoom({ episodes, episodePeriod }: { episodes: EpisodeRow[] | null; episodePeriod: string }) {
  const [tab, setTab] = useState(0);
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState("");
  const [gear, setGear] = useState(false);
  const load = useCallback(() => call("").then((j) => { setHome(j); setError(""); }).catch((e) => setError(`讀取失敗：${e.message}`)), []);
  useEffect(() => { load(); }, [load]);
  const show = (id: string, note = "") => { setOpen(id); setNotice(note); setGear(false); };
  const go = (n: number) => { setTab(n); setOpen(""); setGear(false); setNotice(""); };
  const toForm = () => { setOpen(""); setTab(0); window.scrollTo({ top: 0 }); };
  // 還沒存的內容不能被靜默蓋掉：改善草稿的手動修改、「新增市調」裡沒送出的草稿，離開或取代前先問
  const dirty = useRef(false);
  const [ask, setAsk] = useState<{ msg: string; yes: string; fn: () => void } | null>(null);
  const setDirty = useCallback((b: boolean) => { dirty.current = b; }, []);
  const guard = useCallback((fn: () => void) => { if (dirty.current) setAsk({ msg: "改善草稿裡有你手動修改的內容，還沒套用。", yes: "放棄修改", fn }); else fn(); }, []);
  const filled = (d: Draft | null) => !!d && (!!d.input.productName.trim() || d.input.variants.some((v) => v.text.trim() || v.files.length || v.price));
  const openDraft = (d: Draft, then: () => void) => {
    const run = () => { setDraft(d); then(); };
    if (filled(draft) && JSON.stringify(draft) !== JSON.stringify(d)) setAsk({ msg: "「新增市調」裡還有一份沒送出的草稿，繼續會取代它。", yes: "取代草稿", fn: run }); else run();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="AI 市調室" className="flex-1 grid grid-cols-3 gap-1 bg-white p-1.5 rounded-2xl border border-brand-border shadow-sm">
          {TABS.map((t, n) => <button key={t} type="button" role="tab" aria-selected={tab === n && !gear} onClick={() => guard(() => go(n))} className={`min-h-[44px] rounded-xl text-sm font-extrabold ${tab === n && !gear ? "bg-brand-orange text-white" : "text-brand-muted hover:bg-gray-50"}`}>{t}</button>)}
        </div>
        <button type="button" aria-label="進階設定" aria-pressed={gear} title="進階設定" onClick={() => guard(() => setGear(!gear))} className={`w-14 h-14 rounded-2xl border border-brand-border shadow-sm text-xl ${gear ? "bg-brand-dark text-white" : "bg-white"}`}>⚙</button>
      </div>
      {error && <p role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">{error} <button type="button" className="underline" onClick={load}>重試</button></p>}
      {home?.platformError && <p className="text-xs font-bold text-amber-700">{home.platformError} 的平台資料讀取失敗，影片清單可能不完整。</p>}
      {!home ? !error && <p className={`${box} p-10 text-center text-xs font-bold text-brand-muted`}>載入中…</p> : gear ? <MarketSettings home={home} reload={load} /> : open ? (
        <MarketReport key={open} id={open} notice={notice} home={home} onVerify={() => guard(() => { go(2); window.scrollTo({ top: 0 }); })} guard={guard} setDirty={setDirty} onSplit={(input) => guard(() => openDraft({ input: anew(input) }, toForm))} onBack={() => guard(() => setOpen(""))} onChanged={load} onRetest={(p, input, focus) => guard(() => openDraft({ input: { ...input, auto: false, name: p.name }, parent: parentOf(p), focus }, toForm))} />
      ) : (
        <>
          {tab === 0 && <NewSurvey key={draft?.parent?.id ?? "new"} home={home} draft={draft} setDraft={setDraft} onDone={(id, note) => { setDraft(null); load(); show(id, note); }} />}
          {tab === 1 && <MarketHistory home={home} open={show} reload={load} onCopy={(input, name) => openDraft({ input: anew({ ...input, name: `${name}（複製）` }) }, () => go(0))} onRetest={(p) => { const v = p.versions[p.versions.length - 1]; openDraft({ input: { ...v.input, auto: false, name: p.name }, parent: parentOf(p) }, () => go(0)); }} />}
          {tab === 2 && <MarketVerify open={show} episodes={episodes} episodePeriod={episodePeriod} />}
        </>
      )}
      {ask && (
        <div role="alertdialog" aria-label="還沒儲存的內容" className="fixed bottom-4 inset-x-4 z-30 mx-auto max-w-xl rounded-2xl bg-white border-2 border-brand-orange shadow-lg p-4 space-y-3 text-sm font-bold text-brand-dark">
          <p>⚠ {ask.msg}</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" autoFocus className={primary} onClick={() => setAsk(null)}>留在這裡</button>
            <button type="button" className={btn} onClick={() => { const f = ask.fn; dirty.current = false; setAsk(null); f(); }}>{ask.yes}</button>
          </div>
        </div>
      )}
      <p className="text-[11px] font-semibold text-brand-muted text-center">AI 市調室的分數都是模擬，不是真人問卷，也不代表實際成交或流量。</p>
    </div>
  );
}
