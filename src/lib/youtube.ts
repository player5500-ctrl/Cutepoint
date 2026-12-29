// YouTube 影片、快照與保存期限的規則（純函式，可直接用 node 測試）。
// YouTube API 政策（Developer Policies III.E.4）對設計的影響：
//  - 只顯示 YouTube 原生數字，不另外計算比率或評分；不與 FB／IG 合計。
//  - 授權至少每 30 天確認一次；失效或解除授權後刪除資料；影片刪除後移除紀錄。
//  - 標題、縮圖等一般資料 30 天內要更新（同步時整批更新）。
import { LATE_LIMIT_MIN, WINDOWS, type Win } from "./reels.ts";

export type YtKind = "SHORTS" | "VIDEO_ON_DEMAND" | "LIVE_STREAM" | "STORY" | "UNKNOWN";
export const KIND_LABEL: Record<YtKind, string> = { SHORTS: "Shorts", VIDEO_ON_DEMAND: "一般影片", LIVE_STREAM: "直播", STORY: "限時動態", UNKNOWN: "類型未知" };

// Data API：即時累計
export interface YtStats { views: number | null; likes: number | null; comments: number | null }
// Analytics API：以太平洋日期整日計，約晚 48～72 小時
export const YT_METRICS = [
  ["views", "觀看次數"],
  ["engagedViews", "有效觀看次數"],
  ["averageViewDuration", "平均觀看秒數"],
  ["averageViewPercentage", "平均觀看百分比%"],
  ["likes", "按讚"],
  ["comments", "留言"],
  ["shares", "分享"],
  ["subscribersGained", "新增訂閱"],
  ["subscribersLost", "取消訂閱"],
] as const;
export type YtMetricKey = (typeof YT_METRICS)[number][0];
export type YtMetrics = Record<YtMetricKey, number | null>;
export const emptyYtMetrics = () => Object.fromEntries(YT_METRICS.map(([k]) => [k, null])) as YtMetrics;

export interface YtSnapshot { targetAt: string; capturedAt: string; offsetMin: number; qualified: true; stats: YtStats }
export interface YtReport { from: string; to: string; at: string; metrics: YtMetrics; final: boolean }
export interface YtVideo {
  id: string;
  title: string;
  publishedAt: string;
  thumb: string;
  lengthSec: number | null;
  kind: YtKind;
  kindAt?: string; // 上次向 YouTube 問內容類型的時間（還沒問到的輪流問）
  privacy: string;
  metaAt: string; // 標題、縮圖等最後更新
  latest: { at: string; stats: YtStats } | null;
  snapshots: Partial<Record<Win, YtSnapshot>>;
  daily: Partial<Record<Win, YtReport>>; // 發布日～目標日的 YouTube 日報合計
  lifetime: YtReport | null;
  retention: { at: string; points: [number, number][] } | null;
  missingAt?: string; // YouTube 已查不到（可能已刪除），下次確認後移除
}
export type YtErrKind = "auth" | "scope" | "quota" | "disabled" | "config" | "network" | "other";
export interface YtStore {
  channel: { id: string; title: string; thumb: string } | null;
  uploads: string; // 上傳清單 ID
  connectedAt: string;
  verifiedAt: string; // 最後一次確認授權有效
  invalidSince?: string;
  videos: Record<string, YtVideo>;
  dataThrough: string; // Analytics 已更新到哪一天（太平洋日期）
  analyticsAt: string;
  lastSync: { at: string; ok: boolean; message: string; kind?: YtErrKind; okAt?: string; count?: number; retryAfter?: string } | null;
}
export const emptyYtStore = (): YtStore => ({ channel: null, uploads: "", connectedAt: "", verifiedAt: "", videos: {}, dataThrough: "", analyticsAt: "", lastSync: null });

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const VERIFY_DAYS = 30;

/** YouTube 的「日」是太平洋時間 */
export const pacificDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
export const nextPacificMidnight = (now: Date) => {
  const today = pacificDay(now);
  let t = Math.ceil(now.getTime() / HOUR) * HOUR;
  while (pacificDay(new Date(t)) === today) t += HOUR;
  return new Date(t).toISOString();
};

/** PT1M5S → 65；P0D（直播）或沒提供 → null */
export function durationSec(v: unknown): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v ?? ""));
  if (!m) return null;
  const [d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + mi * 60 + s || null;
}
// Data API 的統計是字串；沒提供（例如隱藏按讚數）→ null，不當 0
const count = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export interface YtInfo { id: string; title: string; publishedAt: string; thumb: string; lengthSec: number | null; privacy: string; live: string; stats: YtStats }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseVideo(v: any): YtInfo {
  const t = v.snippet?.thumbnails ?? {};
  const s = v.statistics ?? {};
  return {
    id: String(v.id),
    title: String(v.snippet?.title ?? ""),
    publishedAt: String(v.snippet?.publishedAt ?? ""),
    thumb: String((t.medium ?? t.default ?? t.high)?.url ?? ""),
    lengthSec: durationSec(v.contentDetails?.duration),
    privacy: String(v.status?.privacyStatus ?? ""),
    live: String(v.snippet?.liveBroadcastContent ?? "none"),
    stats: { views: count(s.viewCount), likes: count(s.likeCount), comments: count(s.commentCount) },
  };
}

/** Analytics 回應（columnHeaders＋rows）→ 每列一個物件；沒有 rows 就是沒有資料 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function reportRows(json: any): Record<string, string | number>[] {
  const names: string[] = (json?.columnHeaders ?? []).map((c: { name: string }) => c.name);
  return (json?.rows ?? []).map((r: (string | number)[]) => Object.fromEntries(names.map((n, i) => [n, r[i]])));
}
export const toMetrics = (row: Record<string, unknown> | undefined): YtMetrics =>
  Object.fromEntries(YT_METRICS.map(([k]) => [k, typeof row?.[k] === "number" ? Math.round((row[k] as number) * 100) / 100 : null])) as YtMetrics;

/** 每支影片的官方內容類型；沒有、UNSPECIFIED 或不認得 → 未知（不用片長猜 Shorts） */
export function kindsOf(rows: Record<string, string | number>[]): Map<string, YtKind> {
  const best = new Map<string, { kind: YtKind; views: number }>();
  for (const r of rows) {
    const raw = String(r.creatorContentType ?? "").toUpperCase();
    // 文件與實際回傳的大小寫／底線寫法可能不同（shorts、videoOnDemand）
    const kind = ({ SHORTS: "SHORTS", VIDEO_ON_DEMAND: "VIDEO_ON_DEMAND", VIDEOONDEMAND: "VIDEO_ON_DEMAND", LIVE_STREAM: "LIVE_STREAM", LIVESTREAM: "LIVE_STREAM", STORY: "STORY" } as Record<string, YtKind>)[raw];
    const views = Number(r.views ?? 0);
    const id = String(r.video);
    if (kind && (!best.has(id) || best.get(id)!.views < views)) best.set(id, { kind, views });
  }
  return new Map([...best].map(([id, x]) => [id, x.kind]));
}

export const ytTargetAt = (v: YtVideo, w: Win) => new Date(Date.parse(v.publishedAt) + WINDOWS[w] * HOUR).toISOString();
const WINS = Object.keys(WINDOWS) as Win[];
export function ytDue(v: YtVideo, now: Date): Win[] {
  if (v.privacy !== "public" || v.missingAt) return [];
  return WINS.filter((w) => {
    const m = Math.floor((now.getTime() - Date.parse(ytTargetAt(v, w))) / 60_000);
    return !v.snapshots[w] && m >= 0 && m <= LATE_LIMIT_MIN;
  });
}
/** 沒有快照時的狀態：未到／已到期待抓／錯過不回填 */
export const ytState = (v: YtVideo, w: Win, now: Date): "ok" | "pending" | "due" | "missing" =>
  v.snapshots[w] ? "ok" : now.getTime() < Date.parse(ytTargetAt(v, w)) ? "pending" : ytDue(v, now).includes(w) ? "due" : "missing";

/** 套用 Data API 結果。同一影片只有一筆；只新增已公開的影片；快照只建立一次、永不覆蓋。回傳新快照數 */
export function applyVideos(store: YtStore, asked: string[], got: YtInfo[], now: Date): number {
  const at = now.toISOString();
  const seen = new Set(got.map((g) => g.id));
  let made = 0;
  for (const g of got) {
    let v = store.videos[g.id];
    if (!v) {
      if (g.privacy !== "public" || g.live !== "none" || !(Date.parse(g.publishedAt) <= now.getTime())) continue;
      v = store.videos[g.id] = { id: g.id, title: g.title, publishedAt: new Date(g.publishedAt).toISOString(), thumb: g.thumb, lengthSec: g.lengthSec, kind: "UNKNOWN", privacy: g.privacy, metaAt: at, latest: null, snapshots: {}, daily: {}, lifetime: null, retention: null };
    }
    Object.assign(v, { title: g.title, thumb: g.thumb, lengthSec: g.lengthSec, privacy: g.privacy, metaAt: at });
    delete v.missingAt;
    v.latest = { at, stats: g.stats };
    if (g.stats.views === null) continue;
    for (const w of ytDue(v, now)) {
      const targetAt = ytTargetAt(v, w);
      v.snapshots[w] = { targetAt, capturedAt: at, offsetMin: Math.floor((now.getTime() - Date.parse(targetAt)) / 60_000), qualified: true, stats: g.stats };
      made++;
    }
  }
  // 用擁有者授權查詢時，私人影片仍會回傳；查不到＝已刪除。隔次確認才移除，避免一時異常誤刪
  for (const id of asked) {
    const v = store.videos[id];
    if (!v || seen.has(id)) continue;
    if (!v.missingAt) v.missingAt = at;
    else if (now.getTime() - Date.parse(v.missingAt) >= 20 * HOUR) delete store.videos[id];
  }
  return made;
}

/** 24H／72H／7天 對應的 YouTube 日報範圍：發布日～目標時間所在日（太平洋日期，整日） */
export const reportRange = (v: YtVideo, w: Win) => ({ from: pacificDay(new Date(v.publishedAt)), to: pacificDay(new Date(ytTargetAt(v, w))) });
/** 日報延遲 48～72 小時；頻道近期沒有流量時「已更新到」不會前進，超過 7 天就不再等 */
export const reportReady = (to: string, dataThrough: string, now: Date) => dataThrough >= to || now.getTime() - Date.parse(`${to}T00:00:00Z`) > 8 * DAY;

/** 需要（補）查日報的時點，只看近 30 天的影片 */
export function reportsDue(store: YtStore, now: Date, limit = 20): { v: YtVideo; w: Win; from: string; to: string }[] {
  return Object.values(store.videos)
    .filter((v) => !v.missingAt && now.getTime() - Date.parse(v.publishedAt) <= 30 * DAY)
    .flatMap((v) => WINS.map((w) => ({ v, w, ...reportRange(v, w) })))
    .filter(({ v, w, to }) => !v.daily[w]?.final && Date.parse(ytTargetAt(v, w)) <= now.getTime() && reportReady(to, store.dataThrough, now))
    .sort((a, b) => a.to.localeCompare(b.to))
    .slice(0, limit);
}
export const retentionDue = (store: YtStore, now: Date, limit = 8) =>
  Object.values(store.videos)
    .filter((v) => !v.missingAt && (!v.retention || (now.getTime() - Date.parse(v.publishedAt) <= 30 * DAY && now.getTime() - Date.parse(v.retention.at) > 3 * DAY)))
    .sort((a, b) => (a.retention?.at ?? "").localeCompare(b.retention?.at ?? "") || b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, limit);

/** 每小時排程：沒有到期快照、20 小時內同步過 → 不呼叫 API。配額用完則等到重置 */
export function ytSkip(store: YtStore, now: Date): boolean {
  if (Date.parse(store.lastSync?.retryAfter ?? "") > now.getTime()) return true;
  // 暫時性錯誤下次排程就重試；授權或設定問題要等人處理，一天試一次即可
  if (store.lastSync?.kind === "network" || store.lastSync?.kind === "other" || store.lastSync?.kind === "quota") return false;
  if (store.lastSync?.kind) return now.getTime() - Date.parse(store.lastSync.at) < 20 * HOUR;
  return !!store.lastSync && now.getTime() - Date.parse(store.lastSync.at) < 20 * HOUR && !Object.values(store.videos).some((v) => ytDue(v, now).length);
}

/** 授權失效或超過 30 天沒有確認 → 依政策刪除已存資料 */
export function mustPurge(store: YtStore, now: Date): boolean {
  if (!store.channel) return false;
  const since = store.verifiedAt || store.connectedAt;
  return now.getTime() - Date.parse(since) >= VERIFY_DAYS * DAY;
}
export const purgeDate = (store: YtStore) => new Date(Date.parse(store.verifiedAt || store.connectedAt) + VERIFY_DAYS * DAY).toISOString();

export function classifyYt(status: number, reason: string, message: string): YtErrKind {
  if (/quota|rateLimit|dailyLimit|RATE_LIMIT|RESOURCE_EXHAUSTED/i.test(reason) || status === 429) return "quota";
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason) || /has not been used in project|is disabled/i.test(message)) return "disabled";
  if (/invalid_client|unauthorized_client|redirect_uri_mismatch/.test(reason)) return "config";
  if (status === 401 || /invalid_grant|authError|UNAUTHENTICATED/.test(reason)) return "auth";
  if (/insufficientPermissions|SCOPE_INSUFFICIENT/i.test(reason) || status === 403) return "scope";
  return "other";
}
export const YT_ERR_TEXT: Record<YtErrKind, string> = {
  auth: "YouTube 授權已過期或被撤銷，請按「重新授權」",
  scope: "YouTube 授權權限不足，請按「重新授權」並勾選全部唯讀權限",
  quota: "YouTube API 今日配額已用完或呼叫過於頻繁，會自動延後重試",
  disabled: "Google Cloud 尚未啟用 YouTube Data API v3 或 YouTube Analytics API",
  config: "Google OAuth 設定不正確，請檢查用戶端 ID、密鑰與重新導向網址",
  network: "連不上 YouTube，稍後會自動重試",
  other: "YouTube 回傳錯誤，稍後會自動重試",
};
