"use client";

// 進階設定：人物資料庫、Excel 匯入、決策門檻、成本上限、模型與操作紀錄
import { useEffect, useRef, useState } from "react";
import { box, btn, call, download, field, primary, sendFile, tw, type Home } from "@/components/MarketRoom";
import { DIMS, MODELS } from "@/lib/market";
import { FIELDS, SEGMENTS, type Persona } from "@/lib/personas";

interface Preview { sheets: string[]; personas: number; personaSheet: string; errors: string[]; errorCount: number; missing: string[]; ignored: string[]; quota: string[]; pilots: { ep: string; title: string; score: number }[]; diffs: string[] }
const fold = "px-5 py-4 text-sm font-extrabold text-brand-dark cursor-pointer";
const inner = "px-5 pb-5 space-y-3 text-xs font-semibold text-brand-dark";

export default function MarketSettings({ home, reload }: { home: Home; reload: () => void }) {
  const [t, setT] = useState(home.settings.thresholds.map(String));
  const [cap, setCap] = useState([String(home.settings.daily), String(home.settings.monthly)]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ path: string; name: string; preview: Preview; duplicate: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<{ total: number; personas: Persona[] } | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); setMsg(""); try { await fn(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  useEffect(() => { const id = setTimeout(() => call(`?view=personas&q=${encodeURIComponent(q)}`).then(setPeople).catch(() => {}), 300); return () => clearTimeout(id); }, [q, home.personas.version]);
  const P = file?.preview;

  return (
    <div className="space-y-3">
      <h3 className="text-base font-black text-brand-dark">進階設定</h3>
      {msg && <p role="status" className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-bold text-emerald-800">{msg}</p>}
      {err && <p role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">{err}</p>}

      <details open className={box}>
        <summary className={fold}>匯入首輪盲測 Excel</summary>
        <div className={inner}>
          <p>選擇「萌點AI市調室_首輪盲測.xlsx」。會先顯示預覽，確認後才寫入；同一個檔案不會重複匯入。電話、地址等個資欄位一律略過。</p>
          <button type="button" className={btn} disabled={busy} onClick={() => pick.current?.click()}>{busy ? "處理中…" : "選擇 Excel"}</button>
          <input ref={pick} type="file" accept=".xlsx" className="hidden" aria-label="選擇 Excel" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) run(async () => { setFile(null); const up = await sendFile(f, home.dir); setFile({ path: up.path, name: f.name, ...(await call("", { action: "import", path: up.path, name: f.name })) }); }); }} />
          {P && (
            <div className="rounded-2xl border border-brand-border p-3 space-y-1">
              <p className="font-black">{file!.name}</p><p>工作表：{P.sheets.join("、")}</p>
              <p>人物：{P.personas ? `${P.personas} 位（${P.personaSheet}）` : "沒有找到人物表，沿用目前的人物資料庫"}{P.errorCount ? `，${P.errorCount} 列有問題不匯入` : ""}</p>
              {P.errors.length > 0 && <ul className="list-disc pl-5 text-rose-700">{P.errors.map((x) => <li key={x}>{x}</li>)}</ul>}
              {P.personas > 0 && P.missing.length > 0 && <p className="text-amber-700">缺少欄位：{P.missing.join("、")}（留空）</p>}
              {P.ignored.length > 0 && <p className="text-amber-700">略過欄位：{P.ignored.join("、")}</p>}
              {P.quota.length > 0 && <p className="text-amber-700">與規格配額不同：{P.quota.join("、")}</p>}
              <p>盲測紀錄：{P.pilots.length ? P.pilots.map((x) => `${x.ep} ${x.title} ${x.score}`).join("、") : "沒有找到"}</p>
              {P.diffs.length > 0 && <p className="text-amber-700 font-black">與摘要不同（以 Excel 為準）：{P.diffs.join("；")}</p>}
              {file!.duplicate ? <p className="font-black text-rose-700">這個檔案已經匯入過，不會重複匯入。</p> : <button type="button" className={primary} disabled={busy} onClick={() => run(async () => { await call("", { action: "import", path: file!.path, name: file!.name, confirm: true }); setFile(null); setMsg("匯入完成。"); reload(); })}>確認匯入</button>}
            </div>
          )}
          {home.imports.map((x) => <p key={x.at} className="text-brand-muted">{tw(x.at)}｜{x.name}｜人物 {x.personas}、盲測 {x.pilots}{x.diffs.length ? `｜差異：${x.diffs.join("；")}` : ""}</p>)}
        </div>
      </details>

      <details className={box}>
        <summary className={fold}>虛擬消費者資料庫（{home.personas.total.toLocaleString()} 人）</summary>
        <div className={inner}>
          <p>來源：{home.personas.source}｜版本 {home.personas.version}｜{home.personas.diff.length ? `與規格配額不同：${home.personas.diff.join("、")}` : "✓ 年齡與人格配額符合規格"}</p>
          <p className="text-brand-muted">全部是虛構人物。各族群人數：{SEGMENTS.map(([s]) => `${s} ${home.personas.counts[s]}`).join("、")}</p>
          <div className="flex flex-wrap gap-2"><input type="search" aria-label="搜尋人物" placeholder="搜尋人格、縣市、寵物…" className={`${field} sm:!w-64`} value={q} onChange={(e) => setQ(e.target.value)} /><button type="button" className={btn} onClick={() => run(() => download("?view=personas&export=1", "虛擬消費者.xlsx"))}>下載全部（Excel）</button></div>
          {people && <><p>{people.total} 人符合{people.total > 50 ? "，顯示前 50 人" : ""}</p><div className="overflow-auto max-h-96 border border-brand-border rounded-xl"><table className="min-w-[2200px] text-[11px]"><thead className="sticky top-0 bg-brand-peach-light"><tr>{FIELDS.map(([k, l]) => <th key={k} className="p-2 text-left whitespace-nowrap">{l}</th>)}</tr></thead><tbody>{people.personas.map((p) => <tr key={p.id} className="border-t border-brand-border/60">{FIELDS.map(([k]) => { const v = p[k]; return <td key={k} className="p-2 whitespace-nowrap">{Array.isArray(v) ? v.join("、") : typeof v === "boolean" ? (v ? "有" : "無") : typeof v === "number" && (k === "income" || k === "budget") ? v.toLocaleString() : v}</td>; })}</tr>)}</tbody></table></div></>}
        </div>
      </details>

      <details className={box}>
        <summary className={fold}>決策門檻與成本上限</summary>
        <form className={inner} onSubmit={(e) => { e.preventDefault(); run(async () => { await call("", { action: "settings", thresholds: t.map(Number), daily: cap[0], monthly: cap[1] }); setMsg("設定已儲存，只影響之後的新市調。"); reload(); }); }}>
          <div className="grid sm:grid-cols-3 gap-2">{["🟢 建議進行（以上）", "🟡 小幅修改（以上）", "🟠 重新調整（以上）"].map((l, i) => <label key={l}>{l}<input type="number" min={1} max={100} required className={field} value={t[i]} onChange={(e) => setT(t.map((x, k) => (k === i ? e.target.value : x)))} /></label>)}</div>
          <p className="text-brand-muted">低於最後一個門檻＝暫緩投入。這是內部篩選規則，不是市場成功率。</p>
          <div className="grid grid-cols-2 gap-2">{["每日成本上限（美元）", "每月成本上限（美元）"].map((l, i) => <label key={l}>{l}<input type="number" min={0} max={1000} step="0.1" className={field} value={cap[i]} onChange={(e) => setCap(cap.map((x, k) => (k === i ? e.target.value : x)))} /></label>)}</div>
          <p className="text-brand-muted">付費 AI：未串接，保持關閉。目前所有分析費用都是 0；上限會保留給日後串接時使用。累計費用：${home.costs.reduce((a, x) => a + x.usd, 0)}</p>
          <button className={primary} disabled={busy}>儲存設定</button>
        </form>
      </details>

      <details className={box}>
        <summary className={fold}>評分模型</summary>
        <div className={inner}>{MODELS.map((m) => <p key={m.id}><b>{m.name}</b>（{m.since} 起）：{DIMS[m.domain].map((d, i) => `${d.label} ${m.weights[i]}%`).join("、")}</p>)}<p className="text-brand-muted">權重固定，不會自動調整。要改就新增模型版本，舊分數不變。</p></div>
      </details>
      <details className={box}>
        <summary className={fold}>操作紀錄</summary>
        <div className={inner}>{home.log.map((x, i) => <p key={i}>{tw(x.at)}｜{x.what}</p>)}</div>
      </details>
    </div>
  );
}
