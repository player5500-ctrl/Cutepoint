// 短影音 24H／72H／7天 成效快照的規則（純函式，不 import 任何東西，方便直接用 node 測試）
export type Platform = "FB" | "IG";
export type Win = "h24" | "h72" | "d7";
export const WINDOWS: Record<Win, number> = { h24: 24, h72: 72, d7: 168 };
export const WIN_LABEL: Record<Win, string> = { h24: "24H", h72: "72H", d7: "7天" };
export const ON_TIME_MIN = 60; // 目標時間後 60 分鐘內才算合格
export const LATE_LIMIT_MIN = 360; // 超過 6 小時就不再抓，避免用累計值冒充歷史快照

export const METRICS = [
  ["views", "播放量"],
  ["reach", "觸及"],
  ["likes", "按讚"],
  ["comments", "留言"],
  ["shares", "分享"],
  ["avgWatchSec", "平均觀看秒數"],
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
}

export interface ReelStore {
  reels: Record<string, Reel>;
  lastSync: { at: string; ok: boolean; message: string } | null;
}
export const emptyReelStore = (): ReelStore => ({ reels: {}, lastSync: null });

export interface VideoInfo {
  platform: Platform;
  videoId: string;
  publishedAt: string;
  url: string;
  title: string;
  lengthSec: number | null;
}

export function upsertVideo(store: ReelStore, v: VideoInfo): Reel {
  const id = `${v.platform}:${v.videoId}`;
  const old = store.reels[id];
  const next: Reel = old
    ? { ...old, url: v.url || old.url, title: v.title || old.title, lengthSec: v.lengthSec ?? old.lengthSec }
    : { id, ...v, publishedAt: new Date(v.publishedAt).toISOString(), tags: emptyTags(), snapshots: {}, latest: null, errors: {}, audit: [] };
  store.reels[id] = next;
  return next;
}

export const targetAt = (r: Reel, w: Win) => new Date(Date.parse(r.publishedAt) + WINDOWS[w] * 3600_000).toISOString();
const offsetMin = (r: Reel, w: Win, now: Date) => Math.floor((now.getTime() - Date.parse(targetAt(r, w))) / 60_000);

/** 目前可以擷取快照的時段（尚未有快照、已到目標時間、未超過寬限） */
export function dueWindows(r: Reel, now: Date): Win[] {
  return (Object.keys(WINDOWS) as Win[]).filter((w) => {
    const m = offsetMin(r, w, now);
    return !r.snapshots[w] && m >= 0 && m <= LATE_LIMIT_MIN;
  });
}

// 播放量是必要指標：沒拿到就當失敗，下次重試
const usable = (m: Metrics) => m.views !== null;

/** 寫入一次成功的擷取：快照只建立一次、永不覆蓋；最新累計缺值沿用前次，不補 0 */
export function applyCapture(r: Reel, metrics: Metrics, now: Date, source: Snapshot["source"]): Win[] {
  const prev = r.latest?.metrics ?? emptyMetrics();
  r.latest = { at: now.toISOString(), metrics: Object.fromEntries(METRICS.map(([k]) => [k, metrics[k] ?? prev[k]])) as Metrics };
  if (!usable(metrics)) return [];
  const made = dueWindows(r, now);
  for (const w of made) {
    const m = offsetMin(r, w, now);
    // 合格判斷用毫秒，避免 60 分 59 秒被算成 60 分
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

export type Status = "ok" | "late" | "pending" | "due" | "failed" | "missing";
export const STATUS_LABEL: Record<Status, string> = { ok: "同步成功", late: "逾時（不列比較）", pending: "待收集", due: "到期可收集", failed: "失敗（會重試）", missing: "歷史資料缺失" };

export function statusOf(r: Reel, w: Win, now: Date): Status {
  const s = r.snapshots[w];
  if (s) return s.qualified ? "ok" : "late";
  const m = now.getTime() - Date.parse(targetAt(r, w));
  if (m < 0) return "pending";
  if (m > LATE_LIMIT_MIN * 60_000) return "missing";
  return r.errors[w] ? "failed" : "due";
}

// ---------- 比較（只用合格快照、同平台、同觀察期） ----------
export const qualified = (r: Reel, w: Win) => (r.snapshots[w]?.qualified ? r.snapshots[w]!.metrics : null);
export const MIN_SAMPLE = 3;

export function ranking(reels: Reel[], platform: Platform, w: Win) {
  return reels
    .filter((r) => r.platform === platform)
    .flatMap((r) => {
      const views = qualified(r, w)?.views;
      return views === null || views === undefined ? [] : [{ reel: r, views }];
    })
    .sort((a, b) => b.views - a.views);
}

export function growth(r: Reel): { inc: number | null; rate: number | null } {
  const a = qualified(r, "h24")?.views ?? null;
  const b = qualified(r, "h72")?.views ?? null;
  if (a === null || b === null) return { inc: null, rate: null };
  return { inc: b - a, rate: a > 0 ? Math.round(((b - a) / a) * 1000) / 10 : null };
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
    const week = reels.filter((r) => r.platform === p && taipeiDay(r.publishedAt) >= from && taipeiDay(r.publishedAt) <= to);
    lines.push(`【${p}】發布 ${week.length} 支`);
    for (const w of Object.keys(WINDOWS) as Win[]) {
      const rank = ranking(week, p, w);
      if (!rank.length) lines.push(`${WIN_LABEL[w]}：沒有合格快照`);
      else
        lines.push(
          `${WIN_LABEL[w]}：合格 ${rank.length} 支，播放中位數 ${median(rank.map((x) => x.views))}，最高 ${rank[0].views}（${rank[0].reel.title.slice(0, 20) || rank[0].reel.videoId}）${rank.length < MIN_SAMPLE ? "｜樣本不足，僅供參考" : ""}`,
        );
    }
  }
  lines.push("FB 與 IG 的播放量定義不同，不可互相比較或相加。");
  return lines.join("\n");
}
