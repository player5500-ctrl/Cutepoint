"use client";

// 短影音 24H／72H／7天 成效追蹤
import { useEffect, useState } from "react";
import { getAdminKey } from "@/components/AdminGate";
import {
  actualHours, dueWindows, growth, metricText, METRICS, MIN_SAMPLE, QUALITY_LABEL, qualified, ranking, statusOf, STATUS_LABEL, taipeiDay, targetAt, WIN_LABEL, weeklySummary,
  type Metrics, type Platform, type Reel, type ReelStore, type Status, type Tags, type Win,
} from "@/lib/reels";
import { CATEGORIES, categoryOf, coverage, rate } from "@/lib/socialAnalytics";

const WINS: Win[] = ["h24", "h72", "d7"];
const catOf = (r: Reel) => categoryOf(r.title, null, r.tags.category);
const tw = (iso: string) => new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const nf = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString());
const box = "bg-white rounded-3xl border border-brand-border shadow-sm p-4 sm:p-6 min-w-0";
const input = "border border-brand-border rounded-lg px-2 py-1.5 text-xs bg-white w-full min-h-[36px]";
const btn = "min-h-[40px] px-4 rounded-full text-xs font-extrabold border border-brand-border bg-white hover:bg-gray-50 disabled:opacity-40";
const TONE: Record<Status, string> = {
  standard: "bg-emerald-100 text-emerald-800", delayed: "bg-amber-100 text-amber-800", reference: "bg-orange-100 text-orange-800", pending: "bg-gray-100 text-gray-600",
  due: "bg-blue-100 text-blue-800", failed: "bg-red-100 text-red-700", missing: "bg-gray-100 text-gray-500", ignored: "bg-gray-100 text-gray-500",
};
const TRAFFIC = { unknown: "未標示", organic: "自然", paid: "付費" };
const outroLabel = (s: number | null) => (s === null ? "" : `${s} 秒`);
interface PlatformCheck { ok: boolean; name?: string; reels?: number; metrics?: string[]; unsupported?: string[]; kind?: string; message?: string }
interface MetaCheck {
  at: string;
  env: { token: boolean; legacyTokenName: boolean; pageId: boolean; igUserId: boolean };
  token: { ok: boolean; expiresAt: string | null; dataAccessExpiresAt: string | null; scopes: string[] | null; missingScopes: string[]; kind?: string; message?: string };
  fb: PlatformCheck;
  ig: PlatformCheck;
}
const daysLeft = (iso: string) => Math.floor((Date.parse(iso) - Date.now()) / 86400_000);
const emptyFilters = { platform: "", from: "", to: "", category: "", plot: "", tool: "", opening: "", outro: "", traffic: "" };

async function call(path: string, body?: unknown) {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-admin-key": getAdminKey(), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

function MetricForm({ initial, noteRequired, onSave, onCancel }: { initial?: Metrics; noteRequired: boolean; onSave: (m: Record<string, string>, note: string) => void; onCancel: () => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(METRICS.map(([k]) => [k, initial?.[k] == null ? "" : String(initial[k])])));
  const [note, setNote] = useState("");
  return (
    <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); onSave(v, note); }}>
      <p className="text-[11px] text-brand-muted">沒有的數字請留空白，不要填 0。</p>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {METRICS.map(([k, label]) => (
          <label key={k} className="text-[11px]">{label}
            <input className={input} type="number" min="0" step="any" required={k === "views"} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      {noteRequired && <input className={input} required placeholder="更正原因（必填）" value={note} onChange={(e) => setNote(e.target.value)} />}
      <div className="flex gap-2">
        <button className={btn}>儲存</button>
        <button type="button" className={btn} onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}

function ReelCard({ r, now, act }: { r: Reel; now: Date; act: (body: object) => Promise<boolean> }) {
  const [edit, setEdit] = useState<"" | "tags" | "manual" | Win>("");
  const [tags, setTags] = useState<Tags>(r.tags);
  const [len, setLen] = useState("");
  const g = growth(r);
  const due = dueWindows(r, now);
  const save = async (body: object) => { if (await act({ id: r.id, ...body })) setEdit(""); };
  const columns = [
    ...WINS.map((w) => ({ key: w, label: WIN_LABEL[w], metrics: r.snapshots[w]?.metrics })),
    { key: "latest" as const, label: "最新累計", metrics: r.latest?.metrics },
  ];
  if (r.ignored)
    return (
      <article className={`${box} text-xs font-semibold text-brand-muted`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-black break-words">【{r.platform}】{r.title.slice(0, 80) || "（無文字）"}</p>
            <p className="text-[11px]">
              發布 {tw(r.publishedAt)}｜不追蹤：不再向 Meta 查詢，不列入排行與週摘要，已存的資料保留。
              {r.url && <> ｜<a className="underline" href={r.url} target="_blank" rel="noreferrer">開啟影片</a></>}
            </p>
          </div>
          <button className={btn} onClick={() => act({ id: r.id, action: "ignore", ignored: false })}>恢復追蹤</button>
        </div>
      </article>
    );
  return (
    <article className={`${box} text-xs font-semibold text-brand-dark space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-black break-words">【{r.platform}】{r.title.slice(0, 80) || "（無文字）"}</p>
          <p className="text-[11px] text-brand-muted">
            {r.unpublished ? "尚未公開（排程中或草稿），預定" : "發布"} {tw(r.publishedAt)}｜片長 {r.lengthSec ? `${Math.round(r.lengthSec)} 秒` : "未提供"}｜{catOf(r)}｜{TRAFFIC[r.tags.traffic]}
            {r.url && <> ｜<a className="underline" href={r.url} target="_blank" rel="noreferrer">開啟影片</a></>}
          </p>
        </div>
        <div className="flex gap-2">
          {!!due.length && <button className={btn} onClick={() => setEdit("manual")}>手動填寫 {due.map((w) => WIN_LABEL[w]).join("／")}</button>}
          <button className={btn} onClick={() => { setTags(r.tags); setEdit(edit === "tags" ? "" : "tags"); }}>分類</button>
          <button className={btn} title="Meta 沒有這支的數據時使用；資料保留，可恢復" onClick={() => act({ id: r.id, action: "ignore", ignored: true })}>不追蹤這支</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {WINS.map((w) => {
          const s = statusOf(r, w, now);
          const snap = r.snapshots[w];
          return (
            <div key={w} className="rounded-xl border border-brand-border p-2">
              <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-black ${TONE[s]}`}>{WIN_LABEL[w]}｜{STATUS_LABEL[s]}</span>
              <p className="text-[11px] text-brand-muted mt-1">目標 {tw(targetAt(r, w))}</p>
              {snap && (
                <p className="text-[11px] text-brand-muted">
                  實際 {tw(snap.capturedAt)}（發布後 {actualHours(r, w)} 小時，{snap.source === "manual" ? "手動" : "Meta API"}）
                  <button className="underline ml-1" onClick={() => setEdit(w)}>更正</button>
                </p>
              )}
              {r.errors[w] && !snap && <p className="text-[11px] text-red-700 break-words">{r.errors[w]!.message}（已試 {r.errors[w]!.count} 次）</p>}
            </div>
          );
        })}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] text-[11px]">
          <thead><tr className="text-brand-muted"><th className="text-left">指標</th>{columns.map((c) => <th key={c.key} className="text-right">{c.label}</th>)}</tr></thead>
          <tbody>
            {METRICS.map(([k, label]) => (
              <tr key={k} className="border-t border-gray-100"><td>{label}</td>{columns.map((c) => <td key={c.key} className="text-right">{metricText(r, c.key, k, now)}</td>)}</tr>
            ))}
            <tr className="border-t border-gray-100">
              <td>分享率%</td>
              {columns.map((c) => <td key={c.key} className="text-right">{nf(c.metrics && c.metrics.shares !== null && c.metrics.views !== null ? rate(c.metrics.shares, c.metrics.views) : null)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-[11px]">24H→72H 增量 {nf(g.inc)}｜成長率 {g.rate === null ? "—" : `${g.rate}%`}{g.inc === null && "（需兩個快照）"}</p>
      {!!r.audit.length && (
        <details className="text-[11px]"><summary className="cursor-pointer">更正紀錄 {r.audit.length} 筆</summary>
          {r.audit.map((a, i) => <p key={i}>{tw(a.at)} {WIN_LABEL[a.window]} 播放 {nf(a.before.views)} → {nf(a.after.views)}：{a.note}</p>)}
        </details>
      )}

      {edit === "tags" && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); save({ action: "tags", tags, lengthSec: len }); }}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {([["episode", "集數"], ["character", "主要角色"], ["productionTime", "製作時間"]] as const).map(([k, label]) => (
              <label key={k} className="text-[11px]">{label}<input className={input} value={tags[k] ?? ""} onChange={(e) => setTags({ ...tags, [k]: e.target.value })} /></label>
            ))}
            <label className="text-[11px]">第一個笑點（秒）<input className={input} type="number" min="0" step="any" value={tags.firstLaughSec ?? ""} onChange={(e) => setTags({ ...tags, firstLaughSec: e.target.value === "" ? null : Number(e.target.value) })} /></label>
            <label className="text-[11px]">影片分類
              <select className={input} value={tags.category === "鳥生涼言" ? "鳥有歪理" : (CATEGORIES as readonly string[]).includes(tags.category) ? tags.category : ""} onChange={(e) => setTags({ ...tags, category: e.target.value })}>
                <option value="">自動判斷（{categoryOf(r.title)}）</option>
                {CATEGORIES.filter((c) => c !== "未分類").map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            {([["plot", "劇情類型"], ["opening", "開場方式"]] as const).map(([k, label]) => (
              <label key={k} className="text-[11px]">{label}<input className={input} list={`dl-${k}`} value={tags[k]} onChange={(e) => setTags({ ...tags, [k]: e.target.value })} /></label>
            ))}
            <label className="text-[11px]">製作工具
              <select className={input} value={tags.tool} onChange={(e) => setTags({ ...tags, tool: e.target.value as Tags["tool"] })}>
                <option value="">未標示</option><option>Flow</option><option>Muse</option><option>其他</option>
              </select>
            </label>
            <label className="text-[11px]">片尾秒數<input className={input} type="number" min="0" step="any" value={tags.outroSec ?? ""} onChange={(e) => setTags({ ...tags, outroSec: e.target.value === "" ? null : Number(e.target.value) })} /></label>
            <label className="text-[11px]">流量
              <select className={input} value={tags.traffic} onChange={(e) => setTags({ ...tags, traffic: e.target.value as Tags["traffic"] })}>
                <option value="unknown">未標示</option><option value="organic">自然</option><option value="paid">付費</option>
              </select>
            </label>
            <label className="text-[11px]">片長（秒）<input className={input} type="number" min="1" step="any" placeholder={r.lengthSec ? String(Math.round(r.lengthSec)) : "未提供"} value={len} onChange={(e) => setLen(e.target.value)} /></label>
          </div>
          <div className="flex gap-2"><button className={btn}>儲存</button><button type="button" className={btn} onClick={() => setEdit("")}>取消</button></div>
        </form>
      )}
      {edit === "manual" && <MetricForm noteRequired={false} onCancel={() => setEdit("")} onSave={(metrics) => save({ action: "manual", metrics })} />}
      {(edit === "h24" || edit === "h72" || edit === "d7") && (
        <MetricForm key={edit} initial={r.snapshots[edit]?.metrics} noteRequired onCancel={() => setEdit("")} onSave={(metrics, note) => save({ action: "correct", window: edit, metrics, note })} />
      )}
    </article>
  );
}

export default function ReelTracker() {
  const [store, setStore] = useState<ReelStore | null>(null);
  const [ready, setReady] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [f, setF] = useState(emptyFilters);
  const [win, setWin] = useState<Win>("h24");
  const [withLate, setWithLate] = useState(false);
  const [limit, setLimit] = useState(10);
  const [copied, setCopied] = useState(false);
  const [check, setCheck] = useState<MetaCheck | null>(null);
  const [checking, setChecking] = useState(false);

  // 連線檢查：只讀 Meta，不寫入資料
  const runCheck = () => {
    setChecking(true);
    return call("/api/admin/reels/check")
      .then((j) => setCheck(j))
      .catch((e) => setError(`連線檢查失敗：${e.message}`))
      .finally(() => setChecking(false));
  };

  const load = () =>
    call("/api/admin/reels")
      .then((j) => { setStore(j.store); setReady(j.metaReady); setNow(new Date()); })
      .catch((e) => setError(e.message));
  useEffect(() => { load(); runCheck(); }, []);

  const sync = async () => {
    setBusy(true);
    setError("");
    try { await call("/api/admin/reels/sync?all=1", {}); } catch (e) { setError((e as Error).message); }
    await load();
    setBusy(false);
    runCheck();
  };
  const act = async (body: object) => {
    setError("");
    try { const j = await call("/api/admin/reels", body); setStore(j.store); setNow(new Date()); return true; }
    catch (e) { setError((e as Error).message); return false; }
  };

  if (!store) return <div className={box}><p role="status" className="text-xs font-bold">{error ? `讀取失敗：${error}` : "讀取中…"}</p>{error && <button className={btn} onClick={() => { setError(""); load(); }}>重試</button>}</div>;

  const all = Object.values(store.reels).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const list = all.filter((r) => {
    const d = taipeiDay(r.publishedAt);
    return (!f.platform || r.platform === f.platform) && (!f.from || d >= f.from) && (!f.to || d <= f.to) &&
      (!f.category || catOf(r) === f.category) && (!f.plot || r.tags.plot === f.plot) && (!f.tool || r.tags.tool === f.tool) &&
      (!f.opening || r.tags.opening === f.opening) && (!f.outro || outroLabel(r.tags.outroSec) === f.outro) && (!f.traffic || r.tags.traffic === f.traffic);
  });
  const uniq = (get: (r: Reel) => string) => [...new Set(all.map(get).filter(Boolean))];
  const due = all.flatMap((r) => dueWindows(r, now).map((w) => `${r.platform} ${r.title.slice(0, 12) || r.videoId}（${WIN_LABEL[w]}）`));
  const select = (key: keyof typeof emptyFilters, label: string, options: [string, string][]) => (
    <label className="text-[11px]">{label}
      <select className={input} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
        <option value="">全部</option>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
  const same = (a: string[]) => a.map((x): [string, string] => [x, x]);
  const summary = CATEGORIES.filter((c) => list.some((r) => catOf(r) === c))
    .map((c) => `■ ${c}\n${weeklySummary(list.filter((r) => catOf(r) === c), now)}`)
    .join("\n\n") || weeklySummary(list, now);

  return (
    <div className="space-y-4 text-brand-dark">
      <div className={`${box} space-y-2 text-xs font-semibold`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="status">
            <p className="font-black">自動同步：{ready ? "由店內電腦排程執行（建議每小時，電腦需開機）" : "尚未設定權杖"}</p>
            {(["FB", "IG"] as const).map((p) => {
              const s = store.lastSync?.platforms?.[p];
              const waiting = Date.parse(s?.retryAfter ?? "") > now.getTime();
              return (
                <p key={p} className={!s ? "text-brand-muted" : s.ok ? "text-emerald-700" : "text-red-700"}>
                  {p}：{!s ? "尚未同步" : s.ok ? "✓ 正常" : waiting ? `⚠ Meta 限流，${tw(s.retryAfter!)} 後重試` : `⚠ ${(s.message || "同步失敗").split("｜")[0]}`}
                  {(s?.okAt ?? (s?.ok ? store.lastSync?.at : "")) && `｜最後成功 ${tw((s?.okAt ?? store.lastSync?.at)!)}`}
                </p>
              );
            })}
          </div>
          <div className="flex gap-2">
            <button className={btn} disabled={busy || !ready} onClick={sync}>{busy ? "同步中…" : "立即同步／重試"}</button>
            <button className={btn} disabled={checking} onClick={runCheck}>{checking ? "檢查中…" : "測試連線"}</button>
          </div>
        </div>
        {!ready && <p role="alert" className="text-amber-700">尚未設定 Meta 權杖，目前無法自動抓資料。請在 Vercel 設定後重新部署。</p>}
        {(store.lastSync?.kind === "token" || check?.token.kind === "token") && (
          <p role="alert" className="rounded-xl bg-red-50 border border-red-200 text-red-700 p-2 font-black">⛔ Meta 權杖已失效或過期：快照無法自動擷取。請重新產生權杖、更新 Vercel 環境變數並重新部署。</p>
        )}
        {check && (
          <div className="rounded-xl border border-brand-border p-2 space-y-1" aria-label="Meta 連線狀態">
            <p className="font-black">連線狀態（{tw(check.at)} 檢查）</p>
            {([["Facebook", check.fb], ["Instagram", check.ig]] as const).map(([name, p]) => (
              <p key={name} className={p.ok ? "text-emerald-700" : "text-red-700"}>
                {p.ok ? "✓" : "✗"} {name}：{p.ok ? `已連線${p.name ? `（${p.name}）` : ""}，讀到 ${p.reels ?? 0} 支短影音` : p.message || "尚未檢查"}
              </p>
            ))}
            <p className={check.token.ok ? "text-emerald-700" : "text-red-700"}>
              {check.token.ok ? "✓" : "✗"} 權杖：{check.token.ok ? "有效" : check.token.message || "無法確認"}
              {check.token.expiresAt && `｜到期：${check.token.expiresAt === "never" ? "不會過期" : `${tw(check.token.expiresAt)}（剩 ${daysLeft(check.token.expiresAt)} 天）`}`}
              {check.token.ok && !check.token.expiresAt && "｜到期日未取得"}
            </p>
            {check.token.expiresAt && check.token.expiresAt !== "never" && daysLeft(check.token.expiresAt) <= 7 && (
              <p role="alert" className="text-amber-700 font-black">⚠ 權杖 7 天內到期，請先換發。</p>
            )}
            {check.token.dataAccessExpiresAt && daysLeft(check.token.dataAccessExpiresAt) <= 14 && (
              <p role="alert" className="text-amber-700">⚠ 資料存取授權將在 {tw(check.token.dataAccessExpiresAt)} 到期，需重新授權。</p>
            )}
            {!!check.token.missingScopes.length && <p className="text-amber-700">權杖缺少權限：{check.token.missingScopes.join("、")}</p>}
            <details className="text-[11px] text-brand-muted break-all">
              <summary className="cursor-pointer">Meta 實際提供的指標</summary>
              <p>FB：{check.fb.metrics?.join("、") || "未取得"}{check.fb.unsupported?.length ? `｜不支援：${check.fb.unsupported.join("、")}` : ""}</p>
              <p>IG：{check.ig.metrics?.join("、") || "未取得"}{check.ig.unsupported?.length ? `｜不支援：${check.ig.unsupported.join("、")}` : ""}</p>
              <p>設定：權杖 {check.env.token ? "✓" : "✗"}{check.env.legacyTokenName ? "（舊名稱）" : ""}｜粉專 ID {check.env.pageId ? "✓" : "自動查詢"}｜IG 帳號 ID {check.env.igUserId ? "✓" : "自動查詢"}</p>
            </details>
          </div>
        )}
        {!!due.length && <p role="alert" className="text-blue-800">⏰ 有 {due.length} 個快照到期：{due.slice(0, 5).join("、")}</p>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <details className="text-[11px] text-brand-muted">
          <summary className="cursor-pointer">規則、紀錄與備份</summary>
          <p>{store.lastSync ? `最近一次：${tw(store.lastSync.at)}｜${store.lastSync.message}` : "尚未同步過"}</p>
          <p>快照品質：目標時間後 2 小時內＝標準；2～6 小時＝延遲；超過 6 小時＝僅供參考；超過 36 小時沒抓到＝缺失，不回填。排程每小時檢查，有到期的才抓。時間為台北時間。</p>
          <button className={btn} onClick={() => {
            const url = URL.createObjectURL(new Blob([JSON.stringify(store, null, 2)], { type: "application/json" }));
            const a = document.createElement("a");
            a.href = url; a.download = `短影音快照備份_${taipeiDay(new Date().toISOString())}.json`; a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}>下載備份</button>
        </details>
      </div>

      <details className={`${box} text-xs font-semibold`}>
        <summary className="cursor-pointer">篩選條件</summary>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-2">
        {select("platform", "平台", [["FB", "Facebook"], ["IG", "Instagram"]])}
        {(["from", "to"] as const).map((k) => (
          <label key={k} className="text-[11px]">{k === "from" ? "發布日起" : "發布日迄"}<input className={input} type="date" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
        ))}
        {select("category", "影片分類", same([...CATEGORIES]))}
        {select("plot", "劇情類型", same(uniq((r) => r.tags.plot)))}
        {select("tool", "Flow／Muse", same(["Flow", "Muse", "其他"]))}
        {select("opening", "開場方式", same(uniq((r) => r.tags.opening)))}
        {select("outro", "片尾長度", same(uniq((r) => outroLabel(r.tags.outroSec))))}
        {select("traffic", "流量", [["organic", "自然"], ["paid", "付費"], ["unknown", "未標示"]])}
        <button className={`${btn} self-end`} onClick={() => setF(emptyFilters)}>清除篩選</button>
      </div>
      </details>
      {(["plot", "opening"] as const).map((k) => <datalist key={k} id={`dl-${k}`}>{uniq((r) => r.tags[k]).map((v) => <option key={v} value={v} />)}</datalist>)}

      <div className={`${box} space-y-3 text-xs font-semibold`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-black text-sm">播放量排名與比較</h3>
          <label className="flex items-center gap-1"><input type="checkbox" checked={withLate} onChange={(e) => setWithLate(e.target.checked)} />含延遲／僅供參考</label>
          <div className="flex gap-1">{WINS.map((w) => <button key={w} aria-pressed={win === w} className={`${btn} ${win === w ? "!bg-brand-dark text-white" : ""}`} onClick={() => setWin(w)}>{WIN_LABEL[w]}</button>)}</div>
        </div>
        {CATEGORIES.filter((c) => (f.category ? c === f.category : c !== "未分類" || list.some((r) => catOf(r) === c))).map((c) => (
          <section key={c} aria-label={c} className="space-y-1 border-t border-gray-100 pt-2">
            <h4 className="font-black">{c}</h4>
            <div className="grid sm:grid-cols-2 gap-4">
              {(["FB", "IG"] as Platform[]).filter((p) => !f.platform || f.platform === p).map((p) => {
                const group = list.filter((r) => r.platform === p && catOf(r) === c && !r.ignored);
                const rank = ranking(group, p, win, !withLate);
                const hidden = ranking(group, p, win).length - rank.length;
                const got = coverage(rank.map((x) => qualified(x.reel, win)!));
                return (
                  <div key={p} className="min-w-0">
                    <p className="font-black">{p}（列入 {rank.length} 支{hidden ? `，另有 ${hidden} 支延遲／僅供參考` : ""}，缺資料 {group.length - rank.length - hidden} 支）</p>
                    {rank.length < MIN_SAMPLE && <p className="text-[11px] text-amber-700">樣本不足（少於 {MIN_SAMPLE} 支），不下結論。</p>}
                    {!!rank.length && <p className={`text-[11px] ${got.every((i) => i.have === rank.length) ? "text-emerald-700" : "text-amber-700"}`}>有資料：{got.map((i) => `${i.label} ${i.have}/${rank.length}`).join("、")}</p>}
                    {rank.slice(0, 10).map((x, i) => (
                      <div key={x.reel.id} className="mt-1">
                        <p className="flex justify-between gap-2 text-[11px]"><span className="truncate">{i + 1}. {x.reel.title || x.reel.videoId}</span><span className="shrink-0">{nf(x.views)}<span className={x.quality === "standard" ? "text-brand-muted" : "text-amber-700"}>（{x.quality === "standard" ? "" : `${QUALITY_LABEL[x.quality]}・`}{actualHours(x.reel, win)} 小時）</span></span></p>
                        <div className="h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-brand-orange" style={{ width: `${(x.views / (rank[0].views || 1)) * 100}%` }} /></div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        <p className="text-[11px] text-brand-muted">括號內是快照實際的發布後時數，各支不同，差距大時比較僅供參考。指標定義不同，FB 與 IG 不可互比：FB 播放不含重播；IG 為瀏覽次數。FB 觸及：Meta 於 2026/6 停用舊指標，短影音 API 目前不提供，留空。FB 留言／分享：Meta 只列出不是 0 的項目，沒列出的視為 0。IG 前3秒留存＝100−略過率（Meta 估計值）。FB 完播率＝留存曲線最後一點（Meta 估計）；IG 完播率與單支新增追蹤 Meta 不提供，可手動填。</p>
      </div>

      <details className={`${box} text-xs font-semibold`}>
        <summary className="cursor-pointer">短影音週摘要（詳細數字）</summary>
        <div className="flex items-center justify-end gap-2">
          <button className={btn} onClick={() => navigator.clipboard?.writeText(summary).then(() => setCopied(true))}>{copied ? "已複製" : "複製"}</button>
        </div>
        <pre className="mt-2 whitespace-pre-wrap font-sans">{summary}</pre>
      </details>

      {list.slice(0, limit).map((r) => <ReelCard key={r.id} r={r} now={now} act={act} />)}
      {!list.length && <p className={`${box} text-xs font-semibold text-center`}>{all.length ? "沒有符合篩選的影片。" : "還沒有影片。設定好 Meta 權杖後按「立即同步」。"}</p>}
      {list.length > limit && <button className={`${btn} w-full`} onClick={() => setLimit(limit + 10)}>顯示更多（剩 {list.length - limit} 支）</button>}
    </div>
  );
}
