"use client";

// YouTube 連接、成效、24H／72H／7天 追蹤，以及跨平台作品對照。數字一律為 YouTube 原生值，不與 FB／IG 合計。
import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { getAdminKey } from "@/components/AdminGate";
import { quality, QUALITY_LABEL, WIN_LABEL, type Platform, type Win } from "@/lib/reels";
import { categoryOf, extractEpisode, type Period } from "@/lib/socialAnalytics";
import { emptyWorkStore, matchWorks, type WorkItem, type WorkStore } from "@/lib/works";
import { episodeOfText, type Issue, type Row } from "@/lib/unified";
import { emptyYtStore, KIND_LABEL, YT_METRICS, ytState, ytTargetAt, reportRange, type YtKind, type YtMetrics, type YtStore, type YtVideo } from "@/lib/youtube";

const box = "bg-white rounded-3xl border border-brand-border shadow-sm p-4 sm:p-6 min-w-0 text-xs font-semibold text-brand-dark";
const btn = "min-h-[40px] px-4 rounded-full text-xs font-extrabold border border-brand-border bg-white hover:bg-gray-50 disabled:opacity-40";
const input = "border border-brand-border rounded-lg px-2 py-1.5 text-xs bg-white min-h-[36px] max-w-full";
const NONE = "暫無資料";
const WAIT = "等待更新";
const WINS: Win[] = ["h24", "h72", "d7"];
const tw = (iso: string) => new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const twFull = (iso: string) => new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
const nf = (v: number | null | undefined, empty = NONE) => (v === null || v === undefined ? empty : v.toLocaleString());
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

export type View = "" | Platform | "YT";
export function PlatformSwitch({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  return (
    <div role="group" aria-label="平台篩選" className="flex flex-wrap gap-1.5">
      {([["", "全部"], ["FB", "Facebook"], ["IG", "Instagram"], ["YT", "YouTube"]] as const).map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`${btn} ${value === k ? "!bg-brand-dark text-white border-brand-dark" : ""}`}>{label}</button>
      ))}
    </div>
  );
}

interface YtView { missingEnv: string[]; connected: boolean; purgeAt: string | null; store: YtStore; works: WorkStore }
async function call(url: string, body?: object) {
  const res = await fetch(url, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", "x-admin-key": getAdminKey() }, body: body && JSON.stringify(body), cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

// Google 導回來時網址上的結果代號
const RESULT: Record<string, string> = {
  ok: "✓ YouTube 頻道已連接，請按「立即同步」取得影片。",
  denied: "你取消了 Google 授權，尚未連接。",
  scope: "授權時沒有勾選全部唯讀權限，請再連接一次並全部勾選。",
  expired: "授權逾時或不是從這個瀏覽器發起，請重新按「連接 YouTube 頻道」。",
  nochannel: "這個 Google 帳號沒有 YouTube 頻道，請改選擁有頻道的帳號。",
  disabled: "Google Cloud 尚未啟用 YouTube Data API v3。",
  config: "Google OAuth 設定不正確，請檢查環境變數與重新導向網址。",
  quota: "YouTube API 今日配額已用完，請明天再連接。",
  failed: "連接失敗，請稍後再試。",
};

export function useYouTube() {
  const [data, setData] = useState<YtView>({ missingEnv: [], connected: false, purgeAt: null, store: emptyYtStore(), works: emptyWorkStore() });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [now, setNow] = useState(() => new Date());
  const load = useCallback(() =>
    call("/api/admin/youtube")
      .then((j) => { setData(j); setLoaded(true); setNow(new Date()); })
      .catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError((e as Error).message); }
    setBusy("");
  };
  return {
    data, loaded, error, notice, busy, now, setNotice,
    connect: () => run("connect", async () => { window.location.assign((await call("/api/admin/youtube", { action: "connect" })).url); }),
    sync: () => run("sync", async () => { try { await call("/api/admin/youtube/sync?all=1", {}); } finally { await load(); } }),
    disconnect: () => run("disconnect", async () => {
      const j = await call("/api/admin/youtube", { action: "disconnect" });
      setData(j);
      setNotice(j.revoked ? "已解除連接，授權已撤銷，YouTube 數據已刪除。" : "已解除連接並刪除數據，但無法向 Google 撤銷授權，請到 Google 帳戶的「第三方存取權」手動移除。");
    }),
    link: (links: Record<string, string | null>, name?: { id: string; text: string }) => run("link", async () => {
      const j = await call("/api/admin/youtube", { action: "link", links, name });
      setData((d) => ({ ...d, works: j.works }));
    }),
  };
}
export type YouTubeApi = ReturnType<typeof useYouTube>;

/** 進頁面時讀取授權結果（讀完就把網址清乾淨） */
export function takeYouTubeResult(): string {
  const q = new URLSearchParams(window.location.search).get("youtube");
  if (!q) return "";
  window.history.replaceState(null, "", window.location.pathname);
  return RESULT[q] ?? RESULT.failed;
}

export function YouTubeConnection({ api }: { api: YouTubeApi }) {
  const [sure, setSure] = useState(false);
  const { data, busy } = api;
  const { store, connected } = data;
  const s = store.lastSync;
  const expired = connected && (s?.kind === "auth" || s?.kind === "scope");
  return (
    <div className={`${box} space-y-2`} aria-label="YouTube 連接狀態">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" className="min-w-0 space-y-0.5">
          <p className="font-black">YouTube：{!api.loaded ? "讀取中…" : connected ? store.channel!.title : "尚未連接"}</p>
          {connected && <p className={expired ? "text-red-700" : "text-emerald-700"}>授權狀態：{expired ? "✗ 需要重新授權" : "✓ 有效（唯讀）"}</p>}
          {connected && <p className="text-brand-muted">最後同步：{s?.okAt ? tw(s.okAt) : "尚未同步"}{store.dataThrough && `｜分析指標更新到 ${store.dataThrough}（太平洋日期）`}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {connected ? (
            <>
              <button className={btn} disabled={!!busy} onClick={api.sync}>{busy === "sync" ? "同步中…" : "立即同步"}</button>
              <button className={`${btn} ${expired ? "!bg-brand-orange text-white" : ""}`} disabled={!!busy} onClick={api.connect}>重新授權</button>
              <button className={btn} disabled={!!busy} onClick={() => setSure(true)}>解除連接</button>
            </>
          ) : (
            <button className={btn} disabled={!api.loaded || !!busy || !!data.missingEnv.length} onClick={api.connect}>連接 YouTube 頻道</button>
          )}
        </div>
      </div>
      {!!data.missingEnv.length && <p className="text-amber-700">尚未完成設定，缺少環境變數：{data.missingEnv.join("、")}。請在 Vercel 設定後重新部署。</p>}
      {connected && s && !s.ok && (
        <p role="alert" className={expired ? "rounded-xl bg-red-50 border border-red-200 text-red-700 p-2 font-black" : "text-amber-700"}>
          ⚠ {s.message.split("｜")[0]}{s.retryAfter && Date.parse(s.retryAfter) > api.now.getTime() ? `（${tw(s.retryAfter)} 後重試）` : ""}
          {expired && data.purgeAt && `。${tw(data.purgeAt)} 前沒有重新授權，已存的 YouTube 數據會依政策刪除。`}
          {s.message.includes("｜") && <span className="block text-xs font-normal opacity-80 break-all">YouTube 回覆：{s.message.split("｜").slice(1).join("｜")}</span>}
        </p>
      )}
      {!connected && s?.message && <p role="alert" className="text-amber-700">⚠ {s.message}</p>}
      {sure && (
        <div role="alertdialog" aria-label="確認解除連接" className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-2">
          <p>解除後會撤銷授權，並<strong>永久刪除</strong>已存的 YouTube 影片數據與快照，無法復原。FB／IG 不受影響。</p>
          <div className="flex gap-2">
            <button className={btn} disabled={!!busy} onClick={() => { setSure(false); api.disconnect(); }}>確定解除並刪除</button>
            <button className={btn} onClick={() => setSure(false)}>取消</button>
          </div>
        </div>
      )}
      {api.notice && <p role="status" className="text-blue-800">{api.notice}</p>}
      {api.error && <p role="alert" className="text-red-700">{api.error}</p>}
      <details className="text-[11px] text-brand-muted">
        <summary className="cursor-pointer">資料使用說明</summary>
        <p>只要求唯讀權限，不會上傳、修改或刪除影片。只有登入後台的管理者看得到。授權每次同步都會確認；失效 30 天或解除連接後刪除數據，YouTube 已刪除的影片會一併移除。</p>
        <p>本功能使用 YouTube API 服務：<a className="underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube 服務條款</a>、<a className="underline" href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google 隱私權政策</a>；也可在 <a className="underline" href="https://security.google.com/settings/security/permissions" target="_blank" rel="noreferrer">Google 帳戶權限頁</a>撤銷。</p>
      </details>
    </div>
  );
}

function Retention({ v }: { v: YtVideo }) {
  const p = v.retention?.points ?? [];
  if (p.length < 2) return <p className="text-brand-muted">觀眾留存曲線：{v.retention ? NONE : WAIT}</p>;
  const top = Math.max(1, ...p.map(([, y]) => y));
  const y = (r: number) => 60 - (r / top) * 56;
  return (
    <figure>
      <figcaption className="text-brand-muted">觀眾留存曲線（{tw(v.retention!.at)} 取得；重複觀看時可能超過 100%）</figcaption>
      <svg viewBox="0 0 200 72" className="w-full max-w-md" role="img" aria-label={`開頭 ${Math.round(p[0][1] * 100)}%，結尾 ${Math.round(p[p.length - 1][1] * 100)}%`}>
        <line x1="0" x2="200" y1={y(0)} y2={y(0)} stroke="#d1d5db" strokeWidth="0.5" />
        <line x1="0" x2="200" y1={y(1)} y2={y(1)} stroke="#d1d5db" strokeWidth="0.5" strokeDasharray="2 2" />
        <polyline fill="none" stroke="#f97316" strokeWidth="1.5" points={p.map(([x, r]) => `${x * 200},${y(r)}`).join(" ")} />
        <text x="0" y="70" fontSize="6" fill="#6b7280">開頭 {Math.round(p[0][1] * 100)}%</text>
        <text x="200" y="70" fontSize="6" fill="#6b7280" textAnchor="end">結尾 {Math.round(p[p.length - 1][1] * 100)}%</text>
      </svg>
    </figure>
  );
}

function VideoHead({ v }: { v: YtVideo }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      {v.thumb.startsWith("https://") && <Image src={v.thumb} alt="" width={64} height={36} className="rounded shrink-0 object-cover w-16 h-9" />}
      <span className="min-w-0">
        <span className="block truncate font-black">{v.title || "（無標題）"}</span>
        <span className="block text-[11px] text-brand-muted">
          {KIND_LABEL[v.kind]}｜{twFull(v.publishedAt).slice(5)}｜{v.lengthSec ? `${v.lengthSec} 秒` : "片長" + NONE}
          {v.privacy !== "public" && "｜目前非公開"}{v.missingAt && "｜YouTube 已查不到，將移除"}
        </span>
      </span>
    </span>
  );
}

const inPeriod = (v: YtVideo, p: Period) => { const d = twFull(v.publishedAt).slice(0, 10); return d >= p.start && d <= p.end; };
const Empty = ({ api, text }: { api: YouTubeApi; text: string }) => <p className="py-4 text-center text-gray-400">{api.data.connected ? text : "尚未連接 YouTube：到「24H／72H／7天」分頁按「連接 YouTube 頻道」。"}</p>;

export function YouTubeList({ api, period }: { api: YouTubeApi; period: Period }) {
  const [all, setAll] = useState(false);
  const [kind, setKind] = useState<YtKind | "">("");
  const [limit, setLimit] = useState(10);
  const videos = Object.values(api.data.store.videos).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const list = videos.filter((v) => (all || inPeriod(v, period)) && (!kind || v.kind === kind));
  return (
    <div className={box}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="font-black">YouTube</h3>
        <select aria-label="影片類型" className={input} value={kind} onChange={(e) => setKind(e.target.value as YtKind | "")}>
          <option value="">全部類型</option>
          {(["SHORTS", "VIDEO_ON_DEMAND", "LIVE_STREAM", "UNKNOWN"] as const).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />不限本期</label>
        <span className="ml-auto text-brand-muted">{list.length} 支</span>
      </div>
      {list.slice(0, limit).map((v) => (
        <details key={v.id} className="border-t border-gray-100 py-2">
          <summary className="cursor-pointer flex items-center justify-between gap-2">
            <VideoHead v={v} />
            <span className="shrink-0 font-black">觀看 {nf(v.latest?.stats.views)}</span>
          </summary>
          <div className="mt-2 rounded-2xl bg-gray-50 p-3 space-y-2 text-[11px]">
            <p className="text-brand-muted">
              資料來源：YouTube｜即時累計 {v.latest ? tw(v.latest.at) : NONE}：觀看 {nf(v.latest?.stats.views)}、按讚 {nf(v.latest?.stats.likes)}、留言 {nf(v.latest?.stats.comments)}｜<a className="underline" href={watchUrl(v.id)} target="_blank" rel="noreferrer">在 YouTube 開啟</a>
            </p>
            <p className="font-black">YouTube 分析指標{v.lifetime ? `（發布至 ${v.lifetime.to}，延遲約 2～3 天）` : ""}</p>
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
              {YT_METRICS.map(([k, label]) => <div key={k} className="flex justify-between gap-2"><dt className="text-brand-muted">{label}</dt><dd>{v.lifetime ? nf(v.lifetime.metrics[k]) : NONE}</dd></div>)}
            </dl>
            <Retention v={v} />
          </div>
        </details>
      ))}
      {!list.length && <Empty api={api} text={videos.length ? "這個條件沒有影片，可勾選「不限本期」。" : "尚無影片，請按「立即同步」。"} />}
      {list.length > limit && <button type="button" className={`${input} w-full font-bold`} onClick={() => setLimit(limit + 20)}>顯示更多（剩 {list.length - limit} 支）</button>}
      <p className="text-[11px] text-brand-muted mt-2">即時累計與分析指標是 YouTube 兩個不同來源，更新時間不同，數字不會完全一致。影片類型以 YouTube 回傳為準，未回傳時顯示「類型未知」。新增／取消訂閱只算在影片觀看頁發生的。</p>
    </div>
  );
}

function Track({ v, now, through }: { v: YtVideo; now: Date; through: string }) {
  const report = (w: Win, k: keyof YtMetrics) => {
    const r = v.daily[w];
    if (r) return nf(r.metrics[k]);
    if (now.getTime() < Date.parse(ytTargetAt(v, w))) return "未到時間";
    // 近 30 天的影片會自動補查，更早的不再補
    return now.getTime() - Date.parse(v.publishedAt) <= 30 * 86400_000 ? WAIT : NONE;
  };
  return (
    <article className={`${box} space-y-3`}>
      <div className="flex items-center justify-between gap-2"><VideoHead v={v} /><a className="underline shrink-0" href={watchUrl(v.id)} target="_blank" rel="noreferrer">開啟</a></div>
      <div className="flex flex-wrap gap-2">
        {WINS.map((w) => {
          const s = v.snapshots[w];
          const st = ytState(v, w, now);
          const early = s && (s.offsetMin < 60 ? `${s.offsetMin} 分` : `${Math.round(s.offsetMin / 6) / 10} 小時`);
          return (
            <div key={w} className="rounded-xl border border-brand-border p-2 text-[11px]">
              <span className={`inline-block rounded-full px-2 py-0.5 font-black ${s ? (quality(s) === "standard" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800") : st === "due" ? "bg-blue-100 text-blue-800" : "bg-gray-100 text-gray-600"}`}>
                {WIN_LABEL[w]}｜{s ? QUALITY_LABEL[quality(s)] : { pending: "未到時間", due: "待同步", missing: "缺失（不回填）", ok: "" }[st]}
              </span>
              <p className="text-brand-muted mt-1">目標 {tw(ytTargetAt(v, w))}</p>
              {s && <p className="text-brand-muted">實際 {tw(s.capturedAt)}（晚 {early}）</p>}
            </div>
          );
        })}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[340px] text-[11px]">
          <thead><tr className="text-brand-muted"><th className="text-left">指標</th>{WINS.map((w) => <th key={w} className="text-right">{WIN_LABEL[w]}</th>)}</tr></thead>
          <tbody>
            <tr><th colSpan={4} scope="rowgroup" className="text-left pt-1">擷取當下累計</th></tr>
            {([["views", "觀看次數"], ["likes", "按讚"], ["comments", "留言"]] as const).map(([k, label]) => (
              <tr key={k} className="border-t border-gray-100"><td>{label}</td>
                {WINS.map((w) => { const s = v.snapshots[w]; const st = ytState(v, w, now); return <td key={w} className="text-right">{s ? nf(s.stats[k]) : { pending: "未到時間", due: "待同步", missing: "缺失", ok: "" }[st]}</td>; })}
              </tr>
            ))}
            <tr><th colSpan={4} scope="rowgroup" className="text-left pt-2">YouTube 日報（發布日至目標日，太平洋整日合計）</th></tr>
            <tr className="text-brand-muted"><td>期間</td>{WINS.map((w) => { const r = reportRange(v, w); return <td key={w} className="text-right whitespace-nowrap">{r.from.slice(5)}～{r.to.slice(5)}</td>; })}</tr>
            {YT_METRICS.map(([k, label]) => <tr key={k} className="border-t border-gray-100"><td>{label}</td>{WINS.map((w) => <td key={w} className="text-right">{report(w, k)}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {!!through && WINS.some((w) => !v.daily[w] && now.getTime() >= Date.parse(ytTargetAt(v, w))) && <p className="text-[11px] text-amber-700">YouTube 日報目前更新到 {through}，晚約 2～3 天；資料出來後會自動補上。</p>}
    </article>
  );
}

export function YouTubeTracker({ api }: { api: YouTubeApi }) {
  const [limit, setLimit] = useState(5);
  const videos = Object.values(api.data.store.videos).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return (
    <section aria-label="YouTube 成效追蹤" className="space-y-4">
      <div className={box}>
        <h3 className="font-black text-sm">YouTube 24H／72H／7天 追蹤</h3>
        <p className="text-[11px] text-brand-muted mt-1">「擷取當下累計」只在滿時點後 36 小時內抓一次，標示實際擷取時間，錯過就列缺失，不用目前累計回填。「YouTube 日報」是官方按日統計，不是剛好 24／72 小時，請與上方分開看。</p>
        {!videos.length && <Empty api={api} text="尚無影片，請按「立即同步」。" />}
      </div>
      {videos.slice(0, limit).map((v) => <Track key={v.id} v={v} now={api.now} through={api.data.store.dataThrough} />)}
      {videos.length > limit && <button className={`${btn} w-full`} onClick={() => setLimit(limit + 10)}>顯示更多（剩 {videos.length - limit} 支）</button>}
    </section>
  );
}

// ---------- 跨平台作品對照 ----------
const PLATFORM = { FB: "Facebook", IG: "Instagram", YT: "YouTube" } as const;
export function workItems(rows: Row[], store: YtStore): WorkItem[] {
  return [
    ...rows.filter((x) => !x.pending && !x.reel?.ignored && (x.reel || x.post?.format === "Reel")).map((x): WorkItem => {
      const api = x.reel?.latest?.metrics.views;
      return {
        key: x.key, platform: x.platform, title: x.title, category: x.category, episode: x.episode, at: x.at, url: x.url,
        metric: api !== null && api !== undefined ? `播放 ${api.toLocaleString()}` : x.post?.views !== undefined ? `瀏覽 ${x.post.views.toLocaleString()}（CSV）` : NONE,
      };
    }),
    ...Object.values(store.videos).filter((v) => !v.missingAt).map((v): WorkItem => {
      const episode = episodeOfText(v.title);
      return { key: `YT:${v.id}`, platform: "YT", title: v.title, category: categoryOf(v.title, extractEpisode(v.title)), episode, at: twFull(v.publishedAt), url: watchUrl(v.id), metric: `觀看 ${nf(v.latest?.stats.views)}` };
    }),
  ];
}

export function WorksPanel({ rows, api }: { rows: Row[]; api: YouTubeApi }) {
  const [limit, setLimit] = useState(10);
  const [adding, setAdding] = useState<{ key: string; text: string } | null>(null);
  const items = workItems(rows, api.data.store);
  const { works, loose } = matchWorks(items, api.data.works);
  const none = items.filter((x) => api.data.works.links[x.key] === "");
  const pick = (x: WorkItem, current: string) => (
    adding?.key === x.key ? (
      <form className="flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); const id = `work-${x.key.replace(/[^\w]/g, "").slice(-40)}`; api.link({ [x.key]: id }, { id, text: adding.text }); setAdding(null); }}>
        <input autoFocus required maxLength={60} aria-label="新作品名稱" placeholder="新作品名稱" className={input} value={adding.text} onChange={(e) => setAdding({ key: x.key, text: e.target.value })} />
        <button className={btn}>建立</button><button type="button" className={btn} onClick={() => setAdding(null)}>取消</button>
      </form>
    ) : (
      <select aria-label={`${PLATFORM[x.platform]} ${x.title.slice(0, 20)} 對應的作品`} className={`${input} w-full sm:w-52`} disabled={!!api.busy} value={current}
        onChange={(e) => { const v = e.target.value; if (v === "+") setAdding({ key: x.key, text: x.title.slice(0, 30) }); else api.link({ [x.key]: v === "auto" ? null : v === "-" ? "" : v }); }}>
        {current === "?" && <option value="?">請選擇作品</option>}
        {works.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        <option value="+">＋ 建立新作品</option>
        <option value="-">不歸入作品</option>
        {x.key in api.data.works.links && <option value="auto">恢復自動建議</option>}
      </select>
    )
  );
  const line = (x: WorkItem, current: string, tag?: string) => (
    <div key={x.key} className="flex flex-wrap items-center gap-2 border-t border-gray-100 py-1.5 text-[11px]">
      <span className="bg-gray-100 rounded px-1 shrink-0">{PLATFORM[x.platform]}</span>
      <a className="min-w-0 flex-1 basis-40 truncate underline" href={x.url || undefined} target="_blank" rel="noreferrer">{x.at.slice(5)} {x.title || "（無文字）"}</a>
      <span className="shrink-0 font-black">{x.metric}</span>
      {tag && <span className="shrink-0 text-amber-700">{tag}</span>}
      {pick(x, current)}
    </div>
  );
  return (
    <div className={box}>
      <p className="text-[11px] text-brand-muted mb-2">依集數與作品名稱自動建議；配錯時直接用選單改。各平台「播放／瀏覽／觀看」定義不同，只並列、不加總也不比高低。</p>
      {works.slice(0, limit).map((w) => {
        const guess = w.items.filter((i) => !i.confirmed);
        return (
          <section key={w.id} aria-label={w.name} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-black min-w-0 break-words">{w.name} <span className="text-[10px] text-brand-muted font-semibold">ID：{w.id}</span></h4>
              {!!guess.length && w.items.length > 1 && <button className={btn} disabled={!!api.busy} onClick={() => api.link(Object.fromEntries(guess.map((i) => [i.key, w.id])))}>確認這組配對</button>}
            </div>
            {w.items.map((x) => line(x, w.id, x.confirmed ? undefined : "建議"))}
          </section>
        );
      })}
      {works.length > limit && <button className={`${btn} w-full`} onClick={() => setLimit(limit + 20)}>顯示更多（剩 {works.length - limit} 個作品）</button>}
      {!works.length && <p className="py-4 text-center text-gray-400">還沒有可配對的《鳥事四起》或《鳥有歪理》影片。</p>}
      {!!(loose.length + none.length) && (
        <details className="mt-2"><summary className="cursor-pointer">待配對 {loose.length} 支、不歸入 {none.length} 支</summary>
          {loose.map((x) => line(x, "?"))}{none.map((x) => line(x, "-"))}
        </details>
      )}
      {api.error && <p role="alert" className="text-red-700 mt-2">{api.error}</p>}
    </div>
  );
}

/** 併入「數據檢查」的提醒 */
export function youtubeIssues(api: YouTubeApi): Issue[] {
  const s = api.data.store.lastSync;
  if (!api.data.connected || !s || s.ok) return [];
  const auth = s.kind === "auth" || s.kind === "scope";
  return [{ id: "youtube", level: auth ? "error" : "warn", title: `YouTube：${s.message.split("｜")[0]}`, cause: auth ? "授權過期、被撤銷或權限不足。" : "YouTube API 暫時無法提供資料。", impact: "YouTube 數據停在上次同步，FB／IG 不受影響。", fix: auth ? "到「24H／72H／7天」按「重新授權」。" : "不用處理，下次同步會自動重試。" }];
}
