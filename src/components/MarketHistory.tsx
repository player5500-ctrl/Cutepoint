"use client";

// 歷史紀錄：搜尋、篩選、排序、複製、重測、封存、匯出
import { useState } from "react";
import { box, btn, call, download, field, PrivateMedia, type Home } from "@/components/MarketRoom";
import { printList } from "@/components/marketPrint";
import { LEVELS, METHOD_LABEL, MODES, MODE_LABEL, SERIES, type IndexRow, type Input, type Project } from "@/lib/market";
import { taipeiDay } from "@/lib/reels";

export const verifyState = (r: IndexRow) => (r.track ? (Object.keys(r.track.links).length ? "追蹤中" : "等待發布") : r.seed ? "尚待實際驗證" : "未追蹤");

export default function MarketHistory({ home, open, reload, onCopy, onRetest }: { home: Home; open: (id: string) => void; reload: () => void; onCopy: (i: Input, name: string) => void; onRetest: (p: Project) => void }) {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState("");
  const [series, setSeries] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("new");
  const [archived, setArchived] = useState(false);
  const [limit, setLimit] = useState(30);
  const [error, setError] = useState("");
  const word = q.trim().toLowerCase();
  const rows = home.rows.filter((r) => r.archived === archived && (!word || `${r.name} ${r.series} ${r.episode} ${r.text}`.toLowerCase().includes(word)) && (!mode || r.mode === mode) && (!series || r.series === series) && (!from || taipeiDay(r.createdAt) >= from) && (!to || taipeiDay(r.createdAt) <= to))
    .sort((a, b) => (sort === "high" ? (b.score ?? -1) - (a.score ?? -1) : sort === "low" ? (a.score ?? 101) - (b.score ?? 101) : b.createdAt.localeCompare(a.createdAt)) || a.name.localeCompare(b.name));
  const get = (id: string, then: (p: Project) => void) => call(`?id=${id}`).then((j) => then(j.project)).catch((e) => setError(e.message));

  return (
    <div className="space-y-3">
      <div className={`${box} p-3 sm:p-4 space-y-2`}>
        <input type="search" aria-label="關鍵字搜尋" placeholder="搜尋名稱、集數或內容" className={field} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          <select aria-label="市調類型" className={field} value={mode} onChange={(e) => setMode(e.target.value)}><option value="">全部類型</option>{MODES.map((m) => <option key={m[0]} value={m[0]}>{m[1]}</option>)}</select>
          <select aria-label="系列" className={field} value={series} onChange={(e) => setSeries(e.target.value)}><option value="">全部系列</option>{SERIES.map((s) => <option key={s}>{s}</option>)}</select>
          <select aria-label="排序" className={field} value={sort} onChange={(e) => setSort(e.target.value)}><option value="new">最新在前</option><option value="high">分數高到低</option><option value="low">分數低到高</option></select>
          <input type="date" aria-label="開始日期" className={field} value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" aria-label="結束日期" className={field} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} disabled={!rows.length} onClick={() => download(`?export=1&ids=${rows.slice(0, 150).map((r) => r.id).join(",")}`, "AI市調歷史紀錄.xlsx").catch((e) => setError(e.message))}>匯出 Excel</button>
          <button type="button" className={btn} disabled={!rows.length} onClick={() => setError(printList(rows, verifyState))}>匯出 PDF</button>
          <button type="button" className={btn} aria-pressed={archived} onClick={() => setArchived(!archived)}>{archived ? "← 回到使用中" : "看封存"}</button>
          <span className="text-xs font-bold text-brand-muted">{rows.length} 筆{rows.length > 150 ? "（Excel 一次最多 150 筆，請用篩選縮小範圍）" : ""}</span>
        </div>
      </div>
      {error && <p role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">{error}</p>}
      {!rows.length && <p className={`${box} p-8 text-center text-xs font-bold text-brand-muted`}>{archived ? "沒有封存的紀錄。" : "沒有符合條件的紀錄。"}</p>}
      <ul className="space-y-3">
        {rows.slice(0, limit).map((r) => (
          <li key={r.id} className={`${box} p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3`}>
            <button type="button" onClick={() => open(r.id)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
              {r.thumb ? <PrivateMedia file={{ path: r.thumb, name: r.name, kind: "image" }} className="w-14 h-14" /> : <span className="w-14 h-14 rounded-xl bg-gray-100 flex items-center justify-center text-2xl shrink-0" aria-hidden>{MODES.find((m) => m[0] === r.mode)?.[3]}</span>}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-black text-brand-dark break-words">{r.name}</span>
                <span className="block text-[11px] font-semibold text-brand-muted">{taipeiDay(r.createdAt)}｜{MODE_LABEL[r.mode]}{r.series ? `｜${r.series}` : ""}{r.episode ? ` ${r.episode}` : ""}｜V{r.versions}</span>
                <span className="block text-[11px] font-semibold text-brand-muted">{METHOD_LABEL[r.method]}・{r.model}｜{verifyState(r)}</span>
              </span>
              <span className="text-right shrink-0"><span className="block text-2xl font-black text-brand-dark">{r.score ?? "—"}</span><span className="block text-[11px] font-bold">{LEVELS[r.level].dot} {LEVELS[r.level].name}</span>{r.post !== undefined && <span className="block text-[11px] font-bold text-brand-muted">貼文另計 {r.post ?? "未評估"}</span>}</span>
            </button>
            <span className="grid grid-cols-3 gap-1.5 sm:flex">
              {!r.seed && <button type="button" className={btn} onClick={() => get(r.id, (p) => onCopy(p.versions[p.versions.length - 1].input, p.name))}>複製</button>}
              <button type="button" className={btn} onClick={() => get(r.id, onRetest)}>重新測試</button>
              <button type="button" className={btn} onClick={() => call("", { action: "archive", id: r.id, archived: !r.archived }).then(reload).catch((e) => setError(e.message))}>{r.archived ? "還原" : "封存"}</button>
            </span>
          </li>
        ))}
      </ul>
      {rows.length > limit && <button type="button" className={btn} onClick={() => setLimit(limit + 30)}>顯示更多</button>}
    </div>
  );
}
