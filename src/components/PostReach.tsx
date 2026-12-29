"use client";

// 社群貼文模組：FB／IG 貼文 CSV 匯入（自動辨識欄位 → 驗證 → 去重合併 → 重新計算）、
// 平台比較、熱門貼文、《鳥事四起》集數、最佳發文時間。
// 統計邏輯全部在 @/lib/socialAnalytics（純函式，有 npm run check:analytics 檢查）。
// 資料存伺服器私有空間（/api/admin/social），localStorage 只當離線暫存；舊的本機資料會自動合併上傳。

import { useEffect, useMemo, useRef, useState } from "react";
import { getAdminKey } from "@/components/AdminGate";
import {
  CATEGORIES,
  categoryOf,
  type Category,
  MATURE_DAYS,
  WEEKDAY_LABEL,
  FIELD_LABEL,
  SNAP_WINDOWS,
  emptyStore,
  mergeStores,
  normalizeStore,
  perThousandReach,
  windowSnapshot,
  extractEpisode,
  followersByPlatform,
  groupStat,
  isMature,
  latestPosts,
  mergeImport,
  parseSocialCsv,
  primaryCount,
  primaryRatio,
  taipeiDate,
  viewRatio,
  weekdayOf,
  type CutepointAnalytics,
  type GroupStat,
  type LatestPost,
  type Period,
  type Platform,
  type SocialStore,
  type EpisodeRecord,
  type ParseResult,
  recordKey,
} from "@/lib/socialAnalytics";

const STORE_KEY = "cp_social_v2";
const OLD_KEY = "cp_post_reach_csv"; // 舊版（只存一份 CSV 原文）
const PLATFORMS: Platform[] = ["FB", "IG"];
const NA = "未提供";

// ---------- 儲存 ----------
function readStore(): SocialStore {
  if (typeof window === "undefined") return emptyStore();
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved) {
      const s = JSON.parse(saved) as SocialStore;
      if (s?.version === 2 && s.posts && s.snapshots) return normalizeStore(s);
    }
    // 舊版資料自動搬移：資料日期取 CSV 內最新一則貼文的日期（不寫死）
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const first = parseSocialCsv(old, { today: taipeiDate() });
      const latest = first.rows.map((r) => r.post.at.slice(0, 10)).sort().pop();
      const parsed = latest ? parseSocialCsv(old, { today: taipeiDate(), dataDate: latest }) : first;
      if (!parsed.fatal && parsed.rows.length) {
        return mergeImport(emptyStore(), parsed, "（舊版資料）", new Date().toISOString()).store;
      }
    }
  } catch {
    /* 損毀的資料視為空 */
  }
  return emptyStore();
}

function writeStore(s: SocialStore): boolean {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

// 編碼：UTF-8（含 BOM）、UTF-16、Big5 皆可讀
function decodeCsv(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    try {
      return new TextDecoder("big5").decode(b);
    } catch {
      return new TextDecoder("utf-8").decode(b);
    }
  }
}

export type SyncState = "loading" | "saved" | "saving" | "local";
export interface ImportOptions {
  dataDate?: string;
  mapping?: Record<string, string>;
  platform?: Platform;
}
export interface Preview extends ParseResult {
  file: string;
  text: string;
  added: number;
  duplicate: number;
}

export interface SocialApi {
  store: SocialStore;
  posts: LatestPost[];
  lastImportDate: string | null; // 最近一次匯入的資料日期；從未匯入 = null
  sync: SyncState;
  syncError: string;
  setOverride: (postKey: string, ep: string) => void;
  saveEpisode: (r: EpisodeRecord) => void;
  setCategory: (postKey: string, category: string) => void;
  preview: (file: File, opts: ImportOptions) => Promise<Preview>;
  commitImport: (p: Preview) => Promise<boolean>;
  retry: () => void;
  download: () => void;
}

export function useSocialStore(): SocialApi {
  const [store, setStore] = useState<SocialStore>(readStore);
  const [sync, setSync] = useState<SyncState>("loading");
  const [syncError, setSyncError] = useState("");
  const latest = useRef(store);
  const posts = useMemo(() => latestPosts(store), [store]);
  const lastImportDate = store.imports.length ? store.imports[store.imports.length - 1].dataDate : null;

  const apply = (next: SocialStore) => {
    latest.current = next;
    setStore(next);
    writeStore(next);
  };

  // 送到伺服器合併；失敗時資料仍留在本機，下次自動再傳
  const push = async (next: SocialStore, raw?: { name: string; text: string }): Promise<boolean> => {
    try {
      const res = await fetch("/api/admin/social", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-key": getAdminKey() },
        body: JSON.stringify({ store: next, raw }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      apply(mergeStores(latest.current, normalizeStore(json.store)));
      setSync("saved");
      setSyncError("");
      return true;
    } catch (e) {
      setSync("local");
      setSyncError(e instanceof Error ? e.message : "連線失敗");
      return false;
    }
  };

  const pull = async () => {
    try {
      const res = await fetch("/api/admin/social", { headers: { "x-admin-key": getAdminKey() }, cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      const server = normalizeStore(json.store);
      const merged = mergeStores(server, latest.current);
      apply(merged);
      // 本機有伺服器沒有的資料（例如舊版只存瀏覽器的紀錄）→ 上傳
      if (JSON.stringify(merged) !== JSON.stringify(mergeStores(server, emptyStore()))) await push(merged);
      else {
        setSync("saved");
        setSyncError("");
      }
    } catch (e) {
      setSync("local");
      setSyncError(e instanceof Error ? e.message : "連線失敗");
    }
  };

  useEffect(() => {
    // pull 內的 setState 皆在 await 之後
    pull();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commit = (next: SocialStore, raw?: { name: string; text: string }) => {
    apply(next);
    setSync("saving");
    return push(next, raw);
  };

  return {
    store,
    posts,
    lastImportDate,
    sync,
    syncError,
    setOverride: (postKey, ep) => {
      const norm = extractEpisode(ep) ?? "";
      if (norm === (store.overrides[postKey] ?? "")) return;
      // 清除以空字串保存，合併時才蓋得掉伺服器舊值
      commit({ ...store, overrides: { ...store.overrides, [postKey]: norm } });
    },
    setCategory: (postKey, category) => {
      // 空字串＝改回自動判斷（保留鍵值，合併時才蓋得掉舊值）
      commit({ ...store, categories: { ...store.categories, [postKey]: category } });
    },
    saveEpisode: (r) => {
      commit({ ...store, episodes: { ...store.episodes, [recordKey(r)]: r } });
    },
    preview: async (file, opts) => {
      const text = decodeCsv(await file.arrayBuffer());
      const parsed = parseSocialCsv(text, { fileName: file.name, today: taipeiDate(), ...opts });
      const r = parsed.fatal ? { added: 0, merged: 0 } : mergeImport(store, parsed, file.name, "");
      return { ...parsed, file: file.name, text, added: r.added, duplicate: r.merged };
    },
    commitImport: (p) => {
      const r = mergeImport(latest.current, p, p.file, new Date().toISOString());
      return commit(r.store, { name: p.file, text: p.text });
    },
    retry: () => {
      setSync("loading");
      pull();
    },
    download: () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(latest.current, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `社群資料備份_${taipeiDate()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}

// ---------- 共用小元件 ----------
const pct = (v: number | undefined) => (v === undefined ? NA : `${v}%`);
const nf = (v: number | undefined | null) => (v === undefined || v === null ? NA : v.toLocaleString());

function statText(s: GroupStat): string {
  if (!s.n || s.median === null) return "無貼文";
  return `${Math.round(s.median)}%／${s.n} 則${s.enough ? "" : " *"}`;
}

function inPeriod(p: LatestPost, period: Period): boolean {
  const d = p.at.slice(0, 10);
  return d >= period.start && d <= period.end;
}

// ---------- 匯入 ----------
export function SyncStatus({ api }: { api: SocialApi }) {
  const text = { loading: "資料讀取中…", saving: "儲存中…", saved: "✓ 已存到伺服器，換裝置也看得到", local: "⚠ 只存在這台瀏覽器" }[api.sync];
  return (
    <p role="status" className={`text-[11px] font-bold ${api.sync === "local" ? "text-amber-700" : "text-emerald-700"}`}>
      {text}
      {api.sync === "local" && (
        <>
          （{api.syncError}）{" "}
          <button type="button" className="underline" onClick={api.retry}>
            重試
          </button>
        </>
      )}
    </p>
  );
}

export function SocialImport({ api }: { api: SocialApi }) {
  const [file, setFile] = useState<File | null>(null);
  const [opts, setOpts] = useState<ImportOptions>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const fb = api.posts.filter((p) => p.platform === "FB").length;
  const ig = api.posts.filter((p) => p.platform === "IG").length;

  const run = async (f: File, next: ImportOptions) => {
    setFile(f);
    setOpts(next);
    setResult("");
    try {
      setPreview(await api.preview(f, next));
    } catch (e) {
      setPreview(null);
      setResult(`讀取失敗：${e instanceof Error ? e.message : "未知錯誤"}`);
    }
  };
  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    const saved = await api.commitImport(preview);
    setResult(
      `匯入完成：成功 ${preview.added}、重複 ${preview.duplicate}（不重算）、失敗 ${preview.errors.length}。${saved ? "" : "伺服器儲存失敗，目前只存在這台瀏覽器。"}`,
    );
    setPreview(null);
    setBusy(false);
  };
  const select = "border border-brand-border rounded-lg px-2 py-1 text-xs bg-white";

  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-extrabold text-brand-dark flex items-center gap-1.5">
          <span>📥</span> 貼文資料匯入
        </h3>
        <label className="text-xs font-bold text-brand-muted flex flex-wrap items-center gap-2">
          選擇 CSV
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy || api.sync === "loading"}
            className="text-xs max-w-full"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) run(f, {});
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <p className="text-[11px] font-semibold text-brand-muted leading-relaxed">
        {api.posts.length
          ? `目前 ${api.posts.length} 則貼文（FB ${fb}／IG ${ig}），最近資料日期 ${api.lastImportDate ?? NA}。`
          : "尚未匯入貼文資料。先預覽、再確認匯入；同一貼文同一天不會重複計算。"}
      </p>
      <SyncStatus api={api} />

      {preview && file && (
        <div className="rounded-2xl border border-brand-border bg-gray-50 p-3 space-y-2 text-xs font-semibold text-brand-dark">
          <p className="font-black">預覽：{preview.file}</p>
          {preview.fatal ? (
            <p role="alert" className="text-red-700">{preview.fatal}</p>
          ) : (
            <p>
              可新增 {preview.added}｜重複 {preview.duplicate}｜失敗 {preview.errors.length}｜資料日期 {preview.dataDate}
            </p>
          )}
          <div className="flex flex-wrap gap-3 text-[11px]">
            <label className="flex items-center gap-1">
              資料日期
              <input type="date" className={select} value={opts.dataDate ?? preview.dataDate} onChange={(e) => run(file, { ...opts, dataDate: e.target.value })} />
            </label>
            <label className="flex items-center gap-1">
              檔案沒有平台欄時
              <select className={select} value={opts.platform ?? ""} onChange={(e) => run(file, { ...opts, platform: (e.target.value || undefined) as Platform | undefined })}>
                <option value="">依檔名辨識</option>
                <option value="FB">Facebook</option>
                <option value="IG">Instagram</option>
              </select>
            </label>
          </div>
          {(!!preview.unknown?.length || !!Object.keys(opts.mapping ?? {}).length) && (
            <details open={!!preview.fatal}>
              <summary className="cursor-pointer">欄位對應（{preview.unknown?.length ?? 0} 欄未辨識）</summary>
              <div className="mt-1 grid sm:grid-cols-2 gap-1.5">
                {[...new Set([...Object.keys(opts.mapping ?? {}), ...(preview.unknown ?? [])])].map((h) => (
                  <label key={h} className="flex items-center justify-between gap-2">
                    <span className="truncate">{h}</span>
                    <select
                      className={select}
                      value={opts.mapping?.[h] ?? ""}
                      onChange={(e) => {
                        const mapping = { ...opts.mapping };
                        if (e.target.value) mapping[h] = e.target.value;
                        else delete mapping[h];
                        run(file, { ...opts, mapping });
                      }}
                    >
                      <option value="">忽略</option>
                      {Object.entries(FIELD_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          )}
          {!!preview.rows.length && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[360px] text-[11px]">
                <thead>
                  <tr className="text-brand-muted text-left">
                    <th>發文時間</th><th>平台</th><th>格式</th><th className="text-right">瀏覽</th><th className="text-right">觸及／瀏覽者</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 5).map((r) => (
                    <tr key={r.post.key}>
                      <td>{r.post.at}</td><td>{r.post.platform}</td><td>{r.post.format}</td>
                      <td className="text-right">{nf(r.snap.views)}</td>
                      <td className="text-right">{nf(r.snap.reach ?? r.snap.viewers)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-brand-muted">預覽前 5 筆，共 {preview.rows.length} 筆</p>
            </div>
          )}
          {!!preview.errors.length && (
            <details>
              <summary className="cursor-pointer">查看失敗的列</summary>
              <ul className="list-disc pl-5">
                {preview.errors.slice(0, 20).map((e) => (
                  <li key={e.line}>第 {e.line} 列：{e.reason}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={busy || !preview.rows.length} onClick={confirm} className="px-4 py-2 rounded-full bg-brand-orange text-white font-bold disabled:opacity-40 min-h-[40px]">
              確認匯入
            </button>
            <button type="button" onClick={() => setPreview(null)} className="px-4 py-2 rounded-full border border-brand-border bg-white font-bold min-h-[40px]">
              取消
            </button>
          </div>
        </div>
      )}
      {result && <p role="status" className="text-xs font-bold text-emerald-800">{result}</p>}
    </div>
  );
}

// ---------- 區塊二：FB、IG 成效比較 ----------
export function PlatformCompare({
  a,
  api,
  period,
}: {
  a: CutepointAnalytics | null;
  api: SocialApi;
  period: Period;
}) {
  const f = followersByPlatform(api.store);
  const has = api.posts.length > 0;
  const rows: { label: string; hint?: string; cell: (pf: Platform) => string }[] = [
    { label: "追蹤者", hint: "最近一次匯入的追蹤者數", cell: (pf) => (f[pf].latest === null ? NA : `${f[pf].latest!.toLocaleString()}`) },
    { label: "淨增粉數", hint: "需至少兩個不同資料日期的追蹤者快照", cell: (pf) => (f[pf].net === null ? NA : `${f[pf].net! > 0 ? "+" : ""}${f[pf].net}`) },
    {
      label: "貼文數（本期）",
      cell: (pf) => (has ? String(api.posts.filter((p) => p.platform === pf && inPeriod(p, period)).length) : NA),
    },
    {
      label: "Reel 表現（中位數）",
      hint: "FB＝瀏覽者÷追蹤者；IG＝觸及人數÷追蹤者",
      cell: (pf) => (has ? statText(groupStat(api.posts.filter((p) => p.platform === pf && p.format === "Reel" && inPeriod(p, period)))) : NA),
    },
    {
      label: "圖片表現（中位數，含多圖）",
      cell: (pf) =>
        has
          ? statText(groupStat(api.posts.filter((p) => p.platform === pf && (p.format === "圖片" || p.format === "多圖") && inPeriod(p, period))))
          : NA,
    },
  ];
  const ga = (pf: Platform) => (a ? (pf === "FB" ? a.facebook : a.instagram) : null);
  const gaRows: { label: string; hint: string; cell: (pf: Platform) => string }[] = [
    { label: "網站導流工作階段", hint: "GA4", cell: (pf) => (ga(pf) ? nf(ga(pf)!.sessions) : "—") },
    { label: "試算（工作階段）", hint: "有試算的工作階段", cell: (pf) => (ga(pf) ? nf(ga(pf)!.calcSessions) : "—") },
    { label: "LINE 點擊（工作階段）", hint: "點擊不等於實際詢問", cell: (pf) => (ga(pf) ? nf(ga(pf)!.lineSessions) : "—") },
    { label: "GA4 詢價事件（工作階段）", hint: "參考值；正式詢價以後端詢價單為準", cell: (pf) => (ga(pf) ? nf(ga(pf)!.inquirySessions) : "—") },
  ];
  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 min-w-0">
      <div className="overflow-x-auto -mx-1 px-1">
        <table className="w-full text-xs min-w-[300px]">
          <thead>
            <tr className="text-brand-muted border-b border-brand-border/60">
              <th className="text-left py-2 font-bold">項目</th>
              {PLATFORMS.map((pf) => (
                <th key={pf} className="text-right py-2 pl-2 font-bold">
                  {pf === "FB" ? "Facebook" : "Instagram"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows, ...gaRows].map((r) => (
              <tr key={r.label} className="border-b border-brand-border/30 last:border-0">
                <th scope="row" className="text-left py-2 pr-2 font-semibold text-brand-dark" title={r.hint}>
                  {r.label}
                </th>
                {PLATFORMS.map((pf) => {
                  const v = r.cell(pf);
                  const muted = v === NA || v === "無貼文" || v === "—";
                  return (
                    <td key={pf} className={`text-right py-2 pl-2 ${muted ? "text-gray-400 font-semibold" : "font-black text-brand-dark"}`}>
                      {v}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] font-semibold text-brand-muted leading-relaxed mt-3">
        FB 指標＝瀏覽者，IG 指標＝觸及人數，定義不同，不直接比較；比例含非追蹤者，可超過 100%。* 樣本少於 3 則。
        {!has && "　貼文欄位需先匯入 CSV。"}
      </p>
    </div>
  );
}

// ---------- 區塊三：熱門貼文與短影音 ----------
type MetricKey = "views" | "reach" | "engagement" | "shares" | "traffic" | "inquiry";
const METRICS: { key: MetricKey; label: string }[] = [
  { key: "views", label: "瀏覽量" },
  { key: "reach", label: "觸及" },
  { key: "engagement", label: "互動" },
  { key: "shares", label: "分享" },
  { key: "traffic", label: "網站導流" },
  { key: "inquiry", label: "GA4 詢價" },
];

function metricOf(p: LatestPost, k: MetricKey): number | undefined {
  if (k === "views") return p.views;
  if (k === "reach") return p.platform === "IG" ? p.reach : undefined; // FB 不提供觸及人數
  if (k === "engagement") return p.engagement;
  if (k === "shares") return p.shares;
  return undefined;
}

function PostDetail({ p, api }: { p: LatestPost; api: SocialApi }) {
  const items: [string, string][] = [
    ["瀏覽量", nf(p.views)],
    ["觸及人數", p.platform === "IG" ? nf(p.reach) : NA],
    ["瀏覽者", nf(p.viewers)],
    ["互動", nf(p.engagement)],
    ["分享", nf(p.shares)],
    ["按讚", nf(p.likes)],
    ["留言", nf(p.comments)],
    ["收藏", nf(p.saves)],
    ["前段觀看留存", pct(p.retention3s)],
    ["平均觀看時間", p.avgWatchSec === undefined ? NA : `${p.avgWatchSec} 秒`],
    ["平均觀看百分比", pct(p.avgWatchPct)],
    ["完播率", pct(p.completionRate)],
    ["影片長度", p.lengthSec === undefined ? NA : `${p.lengthSec} 秒`],
    ["新增追蹤者", nf(p.newFollowers)],
    ["每千次觸及新增粉絲", nf(p.platform === "IG" ? perThousandReach(p.newFollowers, p.reach) : null)],
    ...SNAP_WINDOWS.map((w): [string, string] => {
      const snap = windowSnapshot(p, w.key);
      return [`發布後 ${w.label}`, nf(snap && (p.platform === "IG" ? snap.reach : snap.viewers))];
    }),
    ["相對追蹤者瀏覽比例", viewRatio(p) === null ? NA : `${Math.round(viewRatio(p)!)}%`],
    [p.platform === "IG" ? "相對追蹤者觸及比例" : "相對追蹤者瀏覽者比例", primaryRatio(p) === null ? NA : `${Math.round(primaryRatio(p)!)}%`],
    ["資料日期", `${p.date}（共 ${p.snapshotCount} 份快照）`],
  ];
  return (
    <div data-post={p.key} className="mt-2 mb-3 rounded-2xl bg-gray-50 border border-gray-200 p-3 space-y-2 text-[11px] font-semibold text-brand-dark">
      {p.title && <p className="break-words">{p.title}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {items.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <dt className="text-brand-muted">{k}</dt>
            <dd className={v === NA ? "text-gray-400" : "font-black"}>{v}</dd>
          </div>
        ))}
      </dl>
      <p>
        貼文網址：
        {p.url ? (
          <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-brand-orange underline break-all">
            開啟原始貼文
          </a>
        ) : (
          <span className="text-gray-400">{NA}</span>
        )}
      </p>
      <label className="flex items-center gap-2">
        集數
        <input
          defaultValue={p.episode ?? ""}
          placeholder="EP05（認不出來才需手動填）"
          maxLength={8}
          onBlur={(e) => api.setOverride(p.key, e.target.value)}
          className="border border-brand-border rounded-lg px-2 py-1 text-xs w-44"
        />
      </label>
    </div>
  );
}

export function TopPosts({ a, api, period }: { a: CutepointAnalytics | null; api: SocialApi; period: Period }) {
  const [metric, setMetric] = useState<MetricKey>("views");
  const [platform, setPlatform] = useState<Platform>("FB");
  const [category, setCategory] = useState<Category | "">("");
  const [allTime, setAllTime] = useState(false);

  const inRange = api.posts.filter((p) => p.platform === platform && (allTime || inPeriod(p, period)));
  // 不同類型分開排名；未點選時顯示目前貼文最多的類型
  const count = (c: Category) => inRange.filter((p) => categoryOf(p.title, p.episode, p.category) === c).length;
  const current = category || [...CATEGORIES].sort((a, b) => count(b) - count(a))[0];
  const base = inRange.filter((p) => categoryOf(p.title, p.episode, p.category) === current);
  const top = (metric === "traffic" || metric === "inquiry"
    ? []
    : base
        .map((p) => ({ p, v: metricOf(p, metric) }))
        .filter((x): x is { p: LatestPost; v: number } => x.v !== undefined)
        .sort((x, y) => y.v - x.v)
        .slice(0, 5));
  const missing = metric !== "traffic" && metric !== "inquiry" ? base.length - top.length : 0;

  // 網站導流／詢價：GA4 的貼文（utm_content）排行
  const gaRows = a
    ? [
        ...a.facebook.topContents.map((c) => ({ ...c, pf: "FB" as Platform })),
        ...a.instagram.topContents.map((c) => ({ ...c, pf: "IG" as Platform })),
      ]
        .filter((c) => c.pf === platform)
        .sort((x, y) => (metric === "inquiry" ? y.inquiries - x.inquiries || y.sessions - x.sessions : y.sessions - x.sessions))
        .slice(0, 5)
    : [];

  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 space-y-3 min-w-0">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="排行指標">
        {METRICS.map((m) => (
          <button
            key={m.key}
            type="button"
            role="tab"
            aria-selected={metric === m.key}
            onClick={() => setMetric(m.key)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all ${
              metric === m.key ? "bg-brand-orange text-white shadow-sm" : "bg-gray-100 text-brand-muted hover:bg-gray-200"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-brand-muted">
        {(["FB", "IG"] as const).map((x) => (
          <label key={x} className="flex items-center gap-1">
            <input type="radio" name="top-platform" checked={platform === x} onChange={() => setPlatform(x)} />
            {x}
          </label>
        ))}
        {metric !== "traffic" && metric !== "inquiry" && (
          <label className="flex items-center gap-1 ml-auto">
            <input type="checkbox" checked={allTime} onChange={(e) => setAllTime(e.target.checked)} />
            不限本期（全部已匯入貼文）
          </label>
        )}
      </div>

      {metric !== "traffic" && metric !== "inquiry" && (
        <div className="flex flex-wrap gap-1.5" aria-label="影片分類">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" aria-pressed={current === c} onClick={() => setCategory(c)} className={`min-h-[36px] px-3 rounded-full text-[11px] font-bold border ${current === c ? "bg-brand-dark text-white border-brand-dark" : "bg-white text-brand-muted border-brand-border"}`}>
              {c}（{count(c)}）
            </button>
          ))}
          {count("未分類") > 0 && <p className="w-full text-[10px] font-semibold text-brand-muted">未分類＝CSV 沒有文案欄或文案沒有系列名稱。</p>}
        </div>
      )}

      {metric === "traffic" || metric === "inquiry" ? (
        gaRows.length === 0 ? (
          <p className="text-xs text-gray-400 font-semibold py-4 text-center">本期沒有帶 utm_content 的社群導流（請用一鍵 UTM 網址發文）</p>
        ) : (
          <ol className="space-y-1.5 text-xs">
            {gaRows.map((c, i) => (
              <li key={`${c.pf}-${c.name}`} className="flex items-center justify-between gap-2 border-b border-brand-border/30 pb-1.5 last:border-0">
                <span className="min-w-0 truncate font-semibold text-brand-dark">
                  <span className="text-brand-muted mr-1.5">{i + 1}.</span>
                  <span className="text-[10px] bg-gray-100 rounded px-1 mr-1">{c.pf}</span>
                  {c.name}
                  {c.episode && <span className="ml-1 text-[10px] bg-amber-100 text-amber-800 rounded px-1">{c.episode}</span>}
                </span>
                <span className="shrink-0 font-black text-brand-dark">
                  {metric === "inquiry" ? `${c.inquiries} 詢價` : `${c.sessions} 工作階段`}
                </span>
              </li>
            ))}
          </ol>
        )
      ) : top.length === 0 ? (
        <p className="text-xs text-gray-400 font-semibold py-4 text-center">
          {base.length ? `這 ${base.length} 則貼文沒有提供「${METRICS.find((m) => m.key === metric)!.label}」` : api.posts.length ? (allTime ? `沒有提供「${METRICS.find((m) => m.key === metric)!.label}」的貼文` : "本期沒有貼文；可勾選「不限本期」") : "尚未匯入貼文資料"}
        </p>
      ) : (
        <ol className="text-xs">
          {top.map(({ p, v }, i) => (
            <li key={p.key} className="border-b border-brand-border/30 last:border-0">
              <details>
                <summary className="flex items-center justify-between gap-2 py-2 cursor-pointer list-none">
                  <span className="min-w-0 truncate font-semibold text-brand-dark">
                    <span className="text-brand-muted mr-1.5">{i + 1}.</span>
                    <span className="text-[10px] bg-gray-100 rounded px-1 mr-1">{p.platform}</span>
                    {p.at} {p.format}
                    {p.episode && <span className="ml-1 text-[10px] bg-amber-100 text-amber-800 rounded px-1">{p.episode}</span>}
                  </span>
                  <span className="shrink-0 font-black text-brand-dark">{v.toLocaleString()}</span>
                </summary>
                <PostDetail p={p} api={api} />
              </details>
            </li>
          ))}
        </ol>
      )}
      {missing > 0 && (
        <p className="text-[10px] font-semibold text-brand-muted">
          另有 {missing} 則貼文原始資料{metric === "reach" ? "未提供觸及人數（FB 不提供）" : `未提供${METRICS.find((m) => m.key === metric)!.label}`}，未列入排行。
        </p>
      )}
    </div>
  );
}

// ---------- 《鳥事四起》集數成效 ----------
export function EpisodePanel({ a, api }: { a: CutepointAnalytics | null; api: SocialApi }) {
  const eps = new Set<string>();
  a?.episodes.forEach((e) => eps.add(e.episode));
  api.posts.forEach((p) => p.episode && eps.add(p.episode));
  const unmapped = api.posts.filter((p) => !p.episode && p.title).length;
  if (!eps.size) {
    return (
      <p className="text-[11px] font-semibold text-brand-muted bg-white rounded-3xl border border-brand-border p-4">
        《鳥事四起》集數成效：尚未辨識到集數。請用上方「發文助手」貼上文案發文（文案含 EP05 或「第5集」會自動辨識），或在貼文明細填入集數。
      </p>
    );
  }
  const postOf = (ep: string, pf: Platform) => api.posts.find((p) => p.episode === ep && p.platform === pf);
  const sorted = [...eps].sort();
  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 min-w-0">
      <h3 className="text-sm font-extrabold text-brand-dark mb-3 flex items-center gap-1.5">
        <span>🐦</span> 《鳥事四起》集數成效（FB／IG 同集比較）
      </h3>
      <div className="overflow-x-auto -mx-1 px-1">
        <table className="w-full text-xs min-w-[460px]">
          <thead>
            <tr className="text-brand-muted border-b border-brand-border/60">
              {["集數", "FB 瀏覽者", "IG 觸及", "FB 導流", "IG 導流", "試算", "LINE", "詢價"].map((h, i) => (
                <th key={h} className={`py-2 font-bold whitespace-nowrap ${i === 0 ? "text-left" : "text-right pl-2"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((ep) => {
              const g = a?.episodes.find((e) => e.episode === ep);
              const fbp = postOf(ep, "FB");
              const igp = postOf(ep, "IG");
              const cells = [
                nf(fbp && primaryCount(fbp)),
                nf(igp && primaryCount(igp)),
                g ? nf(g.fbSessions) : "—",
                g ? nf(g.igSessions) : "—",
                g ? nf(g.calcSessions) : "—",
                g ? nf(g.lineSessions) : "—",
                g ? nf(g.inquirySessions) : "—",
              ];
              return (
                <tr key={ep} className="border-b border-brand-border/30 last:border-0">
                  <th scope="row" className="text-left py-2 font-black text-brand-dark">{ep}</th>
                  {cells.map((c, i) => (
                    <td key={i} className={`text-right py-2 pl-2 ${c === NA || c === "—" ? "text-gray-400 font-semibold" : "font-black text-brand-dark"}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] font-semibold text-brand-muted mt-2 leading-relaxed">
        導流／試算／LINE／詢價為 GA4 工作階段，依 utm_content 的集數辨識（只算本期）；瀏覽者／觸及來自貼文 CSV 的最新快照。
        {unmapped > 0 && ` 另有 ${unmapped} 則貼文無法辨識集數，可在熱門貼文明細手動指定。`}
      </p>
    </div>
  );
}

// ---------- 區塊四：最佳發文時間 ----------
export function BestTime({ api }: { api: SocialApi }) {
  const all = api.posts.filter((p) => p.format !== "限時動態");
  const mature = all.filter(isMature);
  if (!all.length) {
    return <p className="text-xs text-gray-400 font-semibold py-4 text-center bg-white rounded-3xl border border-brand-border">尚未匯入貼文資料</p>;
  }
  // 固定列 09～23 時（17 時後必列）；若有更早的貼文也一併列出
  const start = Math.min(9, ...mature.map((p) => Number(p.at.slice(11, 13))));
  const hours = Array.from({ length: 24 - start }, (_, i) => start + i);
  const tables: { title: string; rows: { label: string; match: (p: LatestPost) => boolean }[] }[] = [
    { title: "小時（發文時刻）", rows: hours.map((h) => ({ label: `${String(h).padStart(2, "0")} 時`, match: (p) => Number(p.at.slice(11, 13)) === h })) },
    { title: "星期", rows: WEEKDAY_LABEL.map((w, i) => ({ label: `週${w}`, match: (p) => weekdayOf(p.at) === i })) },
    {
      title: "格式",
      rows: [
        { label: "Reel", match: (p) => p.format === "Reel" },
        { label: "圖片", match: (p) => p.format === "圖片" },
        { label: "多圖", match: (p) => p.format === "多圖" },
      ],
    },
  ];
  // FB、IG 指標定義不同，各自找「樣本足夠（≥3 則）且中位數最高」的小時
  const best = PLATFORMS.map((pf) => {
    const top = tables[0].rows
      .map((r) => ({ label: r.label, s: groupStat(mature.filter((p) => p.platform === pf && r.match(p))) }))
      .filter((x) => x.s.enough && x.s.median !== null)
      .sort((a, b) => b.s.median! - a.s.median!)[0];
    return { pf, text: top ? `${top.label}（中位數 ${Math.round(top.s.median!)}%，${top.s.n} 則）` : "各時段都不足 3 則，暫無建議" };
  });
  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 space-y-4 min-w-0">
      <p className="text-[11px] font-semibold text-brand-muted leading-relaxed">
        只納入發布滿 {MATURE_DAYS} 天的貼文（{mature.length} 則；另有 {all.length - mature.length} 則觀察期不足，暫不比較）。格內為「中位數／樣本數」，
        * 表示樣本少於 3 則、資料不足，不能據此判斷。單一貼文不能直接判定最佳時段。
      </p>
      <div className="grid sm:grid-cols-2 gap-2">
        {best.map((b) => (
          <p key={b.pf} className="rounded-xl border border-brand-border p-3 text-sm font-black text-brand-dark">
            {b.pf} 目前最佳時段：{b.text}
          </p>
        ))}
      </div>
      {tables.map((t) => (
        <details key={t.title} open={t.title.startsWith("小時")}>
          <summary className="text-xs font-bold text-brand-dark cursor-pointer">{t.title}</summary>
          <div className="overflow-x-auto -mx-1 px-1 mt-2">
            <table className="w-full text-xs min-w-[260px]">
              <thead>
                <tr className="text-brand-muted border-b border-brand-border/60">
                  <th className="text-left py-1.5 font-bold">項目</th>
                  {PLATFORMS.map((pf) => (
                    <th key={pf} className="text-right py-1.5 pl-2 font-bold">{pf}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r) => (
                  <tr key={r.label} className="border-b border-brand-border/30 last:border-0">
                    <th scope="row" className="text-left py-1.5 font-semibold text-brand-dark">{r.label}</th>
                    {PLATFORMS.map((pf) => {
                      const v = statText(groupStat(mature.filter((p) => p.platform === pf && r.match(p))));
                      return (
                        <td key={pf} className={`text-right py-1.5 pl-2 ${v === "無貼文" ? "text-gray-400" : "font-black text-brand-dark"}`}>
                          {v}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </div>
  );
}
