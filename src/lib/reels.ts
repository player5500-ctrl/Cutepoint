// 短影音 24H／72H／7天 成效快照的規則（純函式，不 import 任何東西，方便直接用 node 測試）
export type Platform = "FB" | "IG";
export type Win = "h24" | "h72" | "d7";
export const WINDOWS: Record<Win, number> = { h24: 24, h72: 72, d7: 168 };
export const WIN_LABEL: Record<Win, string> = { h24: "24H", h72: "72H", d7: "7天" };
// 2026-12-28 放寬（使用者決定，配合每天 12:00 抓一次）：滿時點後「第一次抓到」的數字就是該時點快照，
// 並保留實際擷取時間；超過 36 小時沒抓到就不補，避免用累計值冒充歷史快照。
export const LATE_LIMIT_MIN = 36 * 60;
export const ON_TIME_MIN = LATE_LIMIT_MIN; // 期限內抓到的都列入比較（舊資料中 qualified=false 的仍不列入）

export const METRICS = [
  ["views", "播放量"],
  ["reach", "觸及"],
  ["likes", "按讚"],
  ["comments", "留言"],
  ["shares", "分享"],
  ["avgWatchSec", "平均觀看秒數"],
  ["totalWatchSec", "總觀看秒數"],
  ["retention3s", "前3秒留存%"],
  ["completionRate", "完播率%"],
  ["newFollowers", "新增追蹤"],
] as const;
export type MetricKey = (typeof METRICS)[number][0];
export type Metrics = Record<MetricKey, number | null>;
export const emptyMetrics = () => Object.fromEntries(METRICS.map(([k]) => [k, null])) as Metrics;

export interface Snapshot {
  targetAt: string; // UTC ISO
  capturedAt: string; // UTC ISO
  source: "meta_api" | "manual";
  offsetMin: number;
  qualified: boolean;
  metrics: Metrics;
}

export interface Tags {
  category: string; // 創作分類／影片類型
  plot: string;
  tool: "" | "Flow" | "Muse" | "其他";
  opening: string;
  outroSec: number | null;
  traffic: "unknown" | "organic" | "paid";
  // 實驗分析用（空白時由「集數紀錄」自動帶入）
  episode?: string;
  character?: string;
  firstLaughSec?: number | null;
  productionTime?: string;
}
export const emptyTags = (): Tags => ({ category: "", plot: "", tool: "", opening: "", outroSec: null, traffic: "unknown" });

export interface Reel {
  id: string; // 平台:影片ID（唯一識別）
  platform: Platform;
  videoId: string;
  publishedAt: string; // UTC ISO
  url: string;
  title: string;
  lengthSec: number | null;
  tags: Tags;
  snapshots: Partial<Record<Win, Snapshot>>;
  latest: { at: string; metrics: Metrics } | null;
  errors: Partial<Record<Win, { at: string; message: string; count: number }>>;
  audit: { at: string; window: Win; before: Metrics; after: Metrics; note: string }[];
  // 不追蹤：不再向 Meta 查詢、不顯示失敗、不列入排行與週摘要；已存的資料保留，可恢復
  ignored?: boolean;
  exactTime?: boolean; // publishedAt 已確認是「公開時間」（FB 的 created_time 其實是上傳時間）
}

export interface ReelStore {
  reels: Record<string, Reel>;
  // kind：失敗原因分類（token＝權杖失效）；platforms：各平台清單是否讀得到
  lastSync: { at: string; ok: boolean; message: string; kind?: string; platforms?: Partial<Record<Platform, PlatformSync>> } | null;
}
export const emptyReelStore = (): ReelStore => ({ reels: {}, lastSync: null });

export interface VideoInfo {
  platform: Platform;
  videoId: string;
  publishedAt: string;
  url: string;
  title: string;
  lengthSec: number | null;
  unpublished?: boolean; // 排程中或草稿：不建立紀錄，公開後才開始記
  exactTime?: boolean;
}

/** 發布時間更正（FB 排程影片原本記成上傳時間）：快照依實際擷取時間重新歸位；對不上任何時點的移到更正紀錄，不刪數字 */
function rebase(r: Reel, publishedAt: string, now: Date) {
  const old = Object.entries(r.snapshots) as [Win, Snapshot][];
  r.publishedAt = publishedAt;
  r.snapshots = {};
  r.errors = {};
  r.audit = [...r.audit];
  for (const [from, s] of old.sort((a, b) => a[1].capturedAt.localeCompare(b[1].capturedAt))) {
    const at = new Date(s.capturedAt);
    const w = abnormal(s.metrics) ? undefined : (Object.keys(WINDOWS) as Win[]).find((x) => !r.snapshots[x] && offsetMin(r, x, at) >= 0 && offsetMin(r, x, at) <= LATE_LIMIT_MIN);
    if (w) r.snapshots[w] = { ...s, targetAt: targetAt(r, w), offsetMin: offsetMin(r, w, at) };
    if (w !== from) r.audit.push({ at: now.toISOString(), window: from, before: s.metrics, after: emptyMetrics(), note: w ? `發布時間更正，改列為 ${WIN_LABEL[w]}` : "發布時間更正，擷取時間不屬於任何時點" });
  }
  if (r.latest && r.latest.at < publishedAt) r.latest = null; // 公開前的數字不算成效
}

export function upsertVideo(store: ReelStore, v: VideoInfo, now = new Date()): Reel {
  const id = `${v.platform}:${v.videoId}`;
  const old = store.reels[id];
  const next: Reel = old
    ? { ...old, url: v.url || old.url, title: v.title || old.title, lengthSec: v.lengthSec ?? old.lengthSec }
    : { id, ...v, publishedAt: new Date(v.publishedAt).toISOString(), tags: emptyTags(), snapshots: {}, latest: null, errors: {}, audit: [] };
  if (v.exactTime) {
    next.exactTime = true;
    const at = new Date(v.publishedAt).toISOString();
    if (Math.abs(Date.parse(at) - Date.parse(next.publishedAt)) > 60_000) rebase(next, at, now);
  }
  store.reels[id] = next;
  return next;
}

/**
 * 套用平台清單：只記已公開的影片。回傳清單是否有變動（新增或移除）。
 * 移除條件：從沒有過真實播放，而且 Meta 說未公開，或 FB 清單讀取成功卻沒有它（排程中的影片不在公開清單）。
 * 有過播放的一律保留，避免把下架影片的歷史刪掉。
 */
export function applyList(store: ReelStore, videos: VideoInfo[], limit = 50): boolean {
  const before = Object.keys(store.reels).sort().join();
  const open = videos.filter((v) => !v.unpublished);
  for (const v of open) upsertVideo(store, v);
  const hidden = new Set(videos.filter((v) => v.unpublished).map((v) => `${v.platform}:${v.videoId}`));
  const fb = videos.filter((v) => v.platform === "FB");
  const listed = new Set(fb.map((v) => `FB:${v.videoId}`));
  // 清單滿額時更舊的影片本來就不會列出，不能當成未公開
  const oldest = fb.length >= limit ? fb.map((v) => new Date(v.publishedAt).toISOString()).sort()[0] : "";
  for (const r of Object.values(store.reels)) {
    const played = [r.latest?.metrics, ...Object.values(r.snapshots).map((s) => s!.metrics)].some((m) => (m?.views ?? 0) > 0);
    const absent = r.platform === "FB" && fb.length > 0 && !listed.has(r.id) && r.publishedAt >= oldest;
    if (!played && !r.ignored && (hidden.has(r.id) || absent)) delete store.reels[r.id];
  }
  return before !== Object.keys(store.reels).sort().join();
}

export const targetAt = (r: Reel, w: Win) => new Date(Date.parse(r.publishedAt) + WINDOWS[w] * 3600_000).toISOString();
const offsetMin = (r: Reel, w: Win, now: Date) => Math.floor((now.getTime() - Date.parse(targetAt(r, w))) / 60_000);

/** 目前可以擷取快照的時段（尚未有快照、已到目標時間、未超過寬限） */
export function dueWindows(r: Reel, now: Date): Win[] {
  if (r.ignored) return [];
  return (Object.keys(WINDOWS) as Win[]).filter((w) => {
    const m = offsetMin(r, w, now);
    return !r.snapshots[w] && m >= 0 && m <= LATE_LIMIT_MIN;
  });
}

// 播放量是必要指標：沒拿到、或與觀看時間矛盾（0 次播放卻有觀看時間）就當失敗，下次重試，不鎖成快照
export const usable = (m: Metrics) => m.views !== null && !abnormal(m);

/** 寫入一次成功的擷取：快照只建立一次、永不覆蓋；最新累計缺值沿用前次，不補 0 */
export function applyCapture(r: Reel, metrics: Metrics, now: Date, source: Snapshot["source"]): Win[] {
  const prev = r.latest?.metrics ?? emptyMetrics();
  r.latest = { at: now.toISOString(), metrics: Object.fromEntries(METRICS.map(([k]) => [k, metrics[k] ?? prev[k]])) as Metrics };
  if (!usable(metrics)) return [];
  const made = dueWindows(r, now);
  for (const w of made) {
    const m = offsetMin(r, w, now);
    const qualified = now.getTime() - Date.parse(targetAt(r, w)) <= ON_TIME_MIN * 60_000;
    r.snapshots[w] = { targetAt: targetAt(r, w), capturedAt: now.toISOString(), source, offsetMin: m, qualified, metrics: { ...metrics } };
    delete r.errors[w];
  }
  return made;
}

export function recordError(r: Reel, message: string, now: Date) {
  for (const w of dueWindows(r, now)) r.errors[w] = { at: now.toISOString(), message, count: (r.errors[w]?.count ?? 0) + 1 };
}

/** 人工更正：只能改已存在的快照數字，時間與來源不變，一定留紀錄 */
export function correct(r: Reel, w: Win, metrics: Metrics, note: string, now: Date) {
  const s = r.snapshots[w];
  if (!s) throw new Error("沒有可更正的快照");
  if (!note.trim()) throw new Error("請填寫更正原因");
  r.audit.push({ at: now.toISOString(), window: w, before: s.metrics, after: metrics, note: note.trim().slice(0, 200) });
  r.snapshots[w] = { ...s, metrics };
}

// ---------- 快照品質：依實際擷取時間與目標時間的差距 ----------
export type Quality = "standard" | "delayed" | "reference";
export const QUALITY_LABEL: Record<Quality, string> = { standard: "標準快照", delayed: "延遲快照", reference: "僅供參考" };
export const quality = (s: Pick<Snapshot, "qualified" | "offsetMin">): Quality => (!s.qualified || s.offsetMin > 360 ? "reference" : s.offsetMin > 120 ? "delayed" : "standard");
// 明顯異常（沒有播放卻有觀看時間）不列入排行
export const abnormal = (m: Metrics) => m.views === 0 && ((m.avgWatchSec ?? 0) > 0 || (m.totalWatchSec ?? 0) > 0);

export type Status = Quality | "pending" | "due" | "failed" | "missing" | "ignored";
export const STATUS_LABEL: Record<Status, string> = { ...QUALITY_LABEL, pending: "待同步", due: "待同步（已到期）", failed: "同步失敗（會重試）", missing: "缺失（不回填）", ignored: "不追蹤" };

export function statusOf(r: Reel, w: Win, now: Date): Status {
  const s = r.snapshots[w];
  if (s) return quality(s);
  if (r.ignored) return "ignored";
  const m = now.getTime() - Date.parse(targetAt(r, w));
  if (m < 0) return "pending";
  if (m > LATE_LIMIT_MIN * 60_000) return "missing";
  return r.errors[w] ? "failed" : "due";
}

// 快照實際是發布後第幾小時抓的
export const actualHours = (r: Reel, w: Win) => (r.snapshots[w] ? Math.round((Date.parse(r.snapshots[w]!.capturedAt) - Date.parse(r.publishedAt)) / 360_000) / 10 : null);

// ---------- 比較（只用期限內抓到的快照、同平台、同觀察期） ----------
export const qualified = (r: Reel, w: Win) => (r.snapshots[w]?.qualified ? r.snapshots[w]!.metrics : null);
export const MIN_SAMPLE = 3;

export function ranking(reels: Reel[], platform: Platform, w: Win, standardOnly = false) {
  return reels
    .filter((r) => r.platform === platform && !r.ignored)
    .flatMap((r) => {
      const m = qualified(r, w);
      if (!m || m.views === null || abnormal(m)) return [];
      const q = quality(r.snapshots[w]!);
      return standardOnly && q !== "standard" ? [] : [{ reel: r, views: m.views, quality: q }];
    })
    .sort((a, b) => b.views - a.views);
}

export function growth(r: Reel): { inc: number | null; rate: number | null } {
  const a = qualified(r, "h24")?.views ?? null;
  const b = qualified(r, "h72")?.views ?? null;
  if (a === null || b === null) return { inc: null, rate: null };
  return { inc: b - a, rate: a > 0 ? Math.round(((b - a) / a) * 1000) / 10 : null };
}

/** 單一指標要顯示的文字：區分「真的 0」「未提供」「待同步」「同步失敗」「缺失」 */
export function metricText(r: Reel, col: Win | "latest", key: MetricKey, now: Date): string {
  const holder = col === "latest" ? r.latest : r.snapshots[col];
  const v = holder?.metrics[key];
  if (v !== null && v !== undefined) return v.toLocaleString();
  if (holder) return "未提供";
  if (col === "latest") return Object.keys(r.errors).length ? "同步失敗" : "待同步";
  const s = statusOf(r, col, now);
  return s === "failed" ? "同步失敗" : s === "missing" ? "缺失" : s === "ignored" ? "不追蹤" : "待同步";
}

// ---------- 同步規劃：到期快照優先，不重查全部歷史影片 ----------
export const SYNC_BATCH = 30;
export const RECENT_DAYS = 9; // 7 天快照期間內
export function planTargets(reels: Reel[], now: Date, manual: boolean, limit = SYNC_BATCH): Reel[] {
  const age = (iso: string) => now.getTime() - Date.parse(iso);
  const stale = (manual ? 1 : 20) * 3600_000; // 快取：剛抓過的不重抓
  return reels
    .filter((r) => !r.ignored)
    .filter((r) => dueWindows(r, now).length || (age(r.publishedAt) <= RECENT_DAYS * 86400_000 && (!r.latest || age(r.latest.at) > stale)) || (!r.latest && age(r.publishedAt) <= 30 * 86400_000))
    .sort((a, b) => dueWindows(b, now).length - dueWindows(a, now).length || b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, limit);
}

/** 每小時排程用：沒有到期快照、20 小時內也更新過影片清單 → 這次不用做事（不呼叫 Meta、不寫儲存） */
export const nothingDue = (s: ReelStore, now: Date) =>
  !!s.lastSync && now.getTime() - Date.parse(s.lastSync.at) < 20 * 3600_000 && !Object.values(s.reels).some((r) => dueWindows(r, now).length);

/** Meta 影片 status → 是否公開與公開時間；沒有提供就回空物件，沿用 created_time */
export function publishInfo(status: unknown, now = new Date()): { publishedAt?: string; unpublished?: boolean } {
  const p = (status as { publishing_phase?: { publish_status?: unknown; publish_time?: unknown } } | null)?.publishing_phase;
  if (!p) return {};
  const t = p.publish_time;
  const ms = typeof t === "number" || /^\d+$/.test(String(t ?? "")) ? Number(t) * 1000 : Date.parse(String(t ?? ""));
  const state = String(p.publish_status ?? "").toLowerCase();
  return { ...(ms > 0 ? { publishedAt: new Date(ms).toISOString() } : {}), ...((state && state !== "published") || ms > now.getTime() ? { unpublished: true } : {}) };
}

/** 限流後的退避：1、2、4、8 小時（上限） */
export const backoffMs = (count: number) => Math.min(2 ** Math.max(count - 1, 0), 8) * 3600_000;

export interface PlatformSync {
  ok: boolean;
  message: string;
  at?: string;
  okAt?: string; // 最後成功同步
  kind?: string;
  rateCount?: number;
  retryAfter?: string;
}

export const taipeiDay = (iso: string) => new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10);

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export function weeklySummary(reels: Reel[], now: Date): string {
  // 最近 7 個完整日（不含今天）
  const from = taipeiDay(new Date(now.getTime() - 7 * 86400_000).toISOString());
  const to = taipeiDay(new Date(now.getTime() - 86400_000).toISOString());
  const lines = [`短影音週摘要（${from}～${to}，依發布日，台北時間）`];
  for (const p of ["FB", "IG"] as const) {
    const week = reels.filter((r) => r.platform === p && !r.ignored && taipeiDay(r.publishedAt) >= from && taipeiDay(r.publishedAt) <= to);
    lines.push(`【${p}】發布 ${week.length} 支`);
    for (const w of Object.keys(WINDOWS) as Win[]) {
      const rank = ranking(week, p, w);
      if (!rank.length) lines.push(`${WIN_LABEL[w]}：沒有快照`);
      else
        lines.push(
          `${WIN_LABEL[w]}：有快照 ${rank.length} 支，播放中位數 ${median(rank.map((x) => x.views))}，最高 ${rank[0].views}（${rank[0].reel.title.slice(0, 20) || rank[0].reel.videoId}）${rank.length < MIN_SAMPLE ? "｜樣本不足，僅供參考" : ""}`,
        );
    }
  }
  lines.push("FB 與 IG 的播放量定義不同，不可互相比較或相加。");
  return lines.join("\n");
}

// ---------- Meta 回應解析（純函式；呼叫 API 的部分在 metaReels.ts） ----------
export type ErrKind = "token" | "permission" | "rate" | "unsupported" | "notfound" | "network" | "other";

// Meta 錯誤碼 → 原因分類
export function classify(code: unknown, subcode: unknown): ErrKind {
  const c = Number(code);
  if (c === 190 || c === 102 || c === 2500) return "token";
  if (c === 100 && Number(subcode) === 33) return "notfound";
  if (c === 803) return "notfound";
  if (c === 100) return "unsupported";
  if (c === 10 || c === 3 || (c >= 200 && c <= 299)) return "permission";
  if (c === 4 || c === 17 || c === 32 || c === 613 || (c >= 80000 && c <= 80014)) return "rate";
  return "other";
}


export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const sum = (o: unknown) => (o && typeof o === "object" ? Object.values(o).reduce<number>((a, v) => a + (num(v) ?? 0), 0) : null);
const sec = (ms: number | null) => (ms === null ? null : Math.round(ms / 100) / 10);


export function parseIg(v: Record<string, unknown>): Metrics {
  const skip = num(v.reels_skip_rate);
  return {
    ...emptyMetrics(),
    views: num(v.views),
    reach: num(v.reach),
    likes: num(v.likes),
    comments: num(v.comments),
    shares: num(v.shares),
    avgWatchSec: sec(num(v.ig_reels_avg_watch_time)),
    totalWatchSec: sec(num(v.ig_reels_video_view_total_time)),
    // Meta 提供的是「前 3 秒略過率」（估計值），留存 = 100 − 略過率
    retention3s: skip === null ? null : Math.round((100 - skip) * 10) / 10,
  };
}

// FB 留存曲線最後一點 = 播到結尾的比例。格式不如預期就回 null，不猜。
export function completionFromGraph(g: unknown): number | null {
  if (!g || typeof g !== "object") return null;
  const pts = Object.entries(g as Record<string, unknown>)
    .map(([k, v]) => [Number(k), num(v)] as const)
    .filter((p): p is readonly [number, number] => Number.isFinite(p[0]) && p[1] !== null)
    .sort((a, b) => a[0] - b[0]);
  if (pts.length < 3) return null;
  const max = Math.max(...pts.map((p) => p[1]));
  if (max <= 0 || max > 100) return null;
  const last = pts[pts.length - 1][1];
  // 0～1 的比例換成百分比
  return Math.round((max <= 1 ? last * 100 : last) * 10) / 10;
}

export function parseFb(v: Record<string, unknown>): Metrics {
  const social = (v.post_video_social_actions ?? null) as Record<string, unknown> | null;
  return {
    ...emptyMetrics(),
    views: num(v.blue_reels_play_count),
    // 舊的觸及（post_impressions_unique）Meta 已於 2026-06 停用，改用替代指標「不重複觀看者」
    reach: num(v.post_total_media_view_unique) ?? num(v.post_impressions_unique),
    likes: sum(v.post_video_likes_by_reaction_type),
    // Meta 只列出不是 0 的項目：有回傳這個欄位但沒列出 → 0；整個欄位沒回傳 → null（使用者 2026-12-28 決定）
    comments: social && typeof social === "object" ? (num(social.COMMENT) ?? 0) : null,
    shares: social && typeof social === "object" ? (num(social.SHARE) ?? 0) : null,
    avgWatchSec: sec(num(v.post_video_avg_time_watched)),
    totalWatchSec: sec(num(v.post_video_view_time)),
    completionRate: completionFromGraph(v.post_video_retention_graph),
    newFollowers: num(v.post_video_followers),
  };
}
