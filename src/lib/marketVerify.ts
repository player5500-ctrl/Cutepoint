// AI 市調室：平台作品配對、真實數據狀態、預測驗證。純函式。
// 只讀既有 24H／72H／7天 快照，不回填、不推算。YouTube 依其政策只列原生數字，不排名、不計算比率。
import { abnormal, qualified, quality, QUALITY_LABEL, statusOf, WIN_LABEL, WINDOWS, type Platform, type Reel, type Win } from "./reels.ts";
import { categoryOf } from "./socialAnalytics.ts";
import { episodeOf, episodeOfText } from "./unified.ts";
import { nameKey } from "./works.ts";
import { reportReady, reportRange, ytState, ytTargetAt, type YtStore, type YtVideo } from "./youtube.ts";
import { DIMS, dimsOf, METHOD_LABEL, modelById, type IndexRow } from "./market.ts";

export type P3 = Platform | "YT";
export const PLATFORM_NAME: Record<P3, string> = { FB: "Facebook", IG: "Instagram", YT: "YouTube" };
/** 可關聯的平台影片（key＝平台:影片唯一ID，不靠集數） */
export interface Video { key: string; platform: P3; title: string; at: string; url: string; series: string; episode: string }

const seriesName = (c: string) => (c === "3D商品影片" ? "萌點3D商品影片" : c === "未分類" ? "" : c);
export function videosOf(reels: Reel[], yt: YtStore): Video[] {
  const a = reels.filter((r) => !r.ignored).map((r): Video => ({ key: r.id, platform: r.platform, title: r.title, at: r.publishedAt, url: r.url, episode: episodeOf(r) ?? "", series: seriesName(categoryOf(r.title, episodeOf(r), r.tags.category)) }));
  const b = Object.values(yt.videos).filter((v) => !v.missingAt).map((v): Video => { const ep = episodeOfText(v.title); return { key: `YT:${v.id}`, platform: "YT", title: v.title, at: v.publishedAt, url: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`, episode: ep ?? "", series: seriesName(categoryOf(v.title, ep)) }; });
  return [...a, ...b].sort((x, y) => y.at.localeCompare(x.at));
}

/** 推薦配對：系列＋集數＋標題計分，只排序不自動確認 */
export function suggestVideos(row: Pick<IndexRow, "name" | "series" | "episode">, videos: Video[], platform: P3): { v: Video; why: string[] }[] {
  const title = nameKey(row.name);
  return videos.filter((v) => v.platform === platform).map((v) => {
    const why: string[] = [], k = nameKey(v.title);
    let n = 0;
    if (row.series && v.series === row.series) { n += 1; why.push("系列相同"); }
    if (row.episode && v.episode === row.episode) { n += 3; why.push("集數相同"); }
    if (title.length >= 3 && k.length >= 3 && (k.includes(title) || title.includes(k))) { n += 4; why.push("標題相符"); }
    return { v, why, n };
  }).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n || b.v.at.localeCompare(a.v.at)).slice(0, 3);
}

// ---------- 真實數據：數值／未提供／等待中／缺失 ----------
export type Cell = number | "未提供" | "等待中" | "缺失";
export const cellText = (c: Cell) => (typeof c === "number" ? c.toLocaleString() : c);
export const ACTUALS = ["播放量", "觸及人數", "前3秒留存%", "平均觀看秒數", "完播率%", "按讚", "留言", "分享", "新增追蹤", "新增訂閱", "每千次播放分享數", "分享÷觸及%", "網站導流", "試算", "詢價", "實際成交"] as const;
export type ActualKey = (typeof ACTUALS)[number];
export interface Actual { state: "ok" | "等待中" | "缺失"; note: string; cells: Record<ActualKey, Cell>; rankable: boolean }
const fill = (c: Cell) => Object.fromEntries(ACTUALS.map((k) => [k, c])) as Record<ActualKey, Cell>;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function actualOf(r: Reel, w: Win, now: Date): Actual {
  const s = r.snapshots[w];
  if (!s) {
    const st = statusOf(r, w, now);
    const lost = st === "missing" || st === "ignored";
    const state = lost ? "缺失" : "等待中";
    return { state, note: st === "ignored" ? "已設為不追蹤" : lost ? "錯過擷取時間，不回填" : st === "pending" ? `發布未滿 ${WIN_LABEL[w]}` : "已到時間，等下次同步", cells: fill(state), rankable: false };
  }
  const m = s.metrics, v = (x: number | null): Cell => x ?? "未提供";
  return {
    state: "ok", note: abnormal(m) ? "數據異常，不列入排名" : QUALITY_LABEL[quality(s)], rankable: !!qualified(r, w) && m.views !== null && !abnormal(m),
    cells: {
      ...fill("未提供"), 播放量: v(m.views), 觸及人數: v(m.reach), "前3秒留存%": v(m.retention3s), 平均觀看秒數: v(m.avgWatchSec), "完播率%": v(m.completionRate), 按讚: v(m.likes), 留言: v(m.comments), 分享: v(m.shares), 新增追蹤: v(m.newFollowers),
      每千次播放分享數: m.shares !== null && m.views ? r2((m.shares / m.views) * 1000) : "未提供", "分享÷觸及%": m.shares !== null && m.reach ? r2((m.shares / m.reach) * 100) : "未提供",
    },
  };
}
/** 單一時間窗的一行摘要；沒有快照就不給數字，0 保留 */
export function actualLine(a: Actual): string {
  if (a.state === "等待中") return "待收集";
  if (a.state === "缺失") return `缺失（${a.note}）`;
  const c = a.cells;
  return `播放 ${cellText(c.播放量)}｜分享÷觸及 ${typeof c["分享÷觸及%"] === "number" ? `${c["分享÷觸及%"]}%` : c["分享÷觸及%"]}｜每千次播放分享 ${cellText(c.每千次播放分享數)}`;
}
export function ytActualOf(y: YtVideo, w: Win, now: Date, through: string): Actual {
  const st = ytState(y, w, now), s = y.snapshots[w], d = y.daily[w]?.metrics;
  const v = (x: number | null | undefined, fallback: Cell): Cell => x ?? fallback;
  const live: Cell = s ? "未提供" : st === "missing" ? "缺失" : "等待中";
  // 日報約晚 48～72 小時；還沒更新到之前是等待中
  const report: Cell = d ? "未提供" : now.getTime() < Date.parse(ytTargetAt(y, w)) || !reportReady(reportRange(y, w).to, through, now) || now.getTime() - Date.parse(y.publishedAt) <= 30 * 86400_000 ? "等待中" : "缺失";
  return {
    state: s ? "ok" : (live as "等待中" | "缺失"), note: "播放、按讚、留言為即時累計快照；其餘為 YouTube 日報（太平洋日期）。依 YouTube 政策不排名", rankable: false,
    cells: { ...fill("未提供"), 播放量: v(s?.stats.views, live), 按讚: v(s?.stats.likes, live), 留言: v(s?.stats.comments, live), 平均觀看秒數: v(d?.averageViewDuration, report), 分享: v(d?.shares, report), 新增訂閱: v(d?.subscribersGained, report) },
  };
}

export interface Tracked {
  id: string; name: string; series: string; episode: string; predictedAt: string; method: string; model: string; scores: Record<string, number | null>; dims: Record<string, number | null>;
  post?: Record<string, number | null>; // 鎖定當下的社群貼文分數（另列，不併入排名）
  videos: { platform: P3; key: string; title: string; url: string; at: string; early: boolean; windows: Record<Win, Actual> }[];
  gone: P3[]; // 已關聯但平台資料裡找不到
}
const WINS = Object.keys(WINDOWS) as Win[];
export function buildTracked(rows: IndexRow[], reels: Record<string, Reel>, yt: YtStore, now: Date): Tracked[] {
  return rows.filter((x) => x.track && !x.archived).map((x) => {
    const t = x.track!;
    const videos: Tracked["videos"] = [], gone: P3[] = [];
    for (const p of ["FB", "IG", "YT"] as const) {
      const key = t.links[p];
      if (!key) continue;
      const r = p === "YT" ? undefined : reels[key], y = p === "YT" ? yt.videos[key.slice(3)] : undefined;
      const at = r?.publishedAt ?? y?.publishedAt;
      if (!at) { gone.push(p); continue; }
      const windows = Object.fromEntries(WINS.map((w) => [w, r ? actualOf(r, w, now) : ytActualOf(y!, w, now, yt.dataThrough)])) as Record<Win, Actual>;
      videos.push({ platform: p, key, title: r?.title ?? y!.title, url: r?.url ?? `https://www.youtube.com/watch?v=${encodeURIComponent(key.slice(3))}`, at, early: t.prediction.at < at, windows });
    }
    return { id: x.id, name: x.name, series: x.series, episode: x.episode, predictedAt: t.prediction.at, method: METHOD_LABEL[t.prediction.method], model: x.model, ...(t.prediction.post ? { post: t.prediction.post } : {}), scores: t.prediction.scores, dims: t.prediction.dims, videos, gone };
  });
}

// ---------- 驗證 ----------
export const MIN_VALID = 10;
/** 同分取平均名次；null 不排名 */
export function ranks(vals: (number | null)[]): (number | null)[] {
  const s = vals.filter((v): v is number => v !== null).sort((a, b) => b - a);
  return vals.map((v) => (v === null ? null : (s.indexOf(v) + s.lastIndexOf(v)) / 2 + 1));
}
export function spearman(a: (number | null)[], b: (number | null)[]): number | null {
  const both = a.map((x, i) => [x, b[i]] as const).filter((x): x is readonly [number, number] => x[0] !== null && x[1] !== null);
  if (both.length < 3) return null;
  const x = ranks(both.map((p) => p[0])) as number[], y = ranks(both.map((p) => p[1])) as number[];
  const m = (both.length + 1) / 2;
  let sxy = 0, sx = 0, sy = 0;
  x.forEach((v, i) => { sxy += (v - m) * (y[i] - m); sx += (v - m) ** 2; sy += (y[i] - m) ** 2; });
  return sx && sy ? r2(sxy / Math.sqrt(sx * sy)) : null;
}
export interface VerifyRow { t: Tracked; at: string; score: number; pred: number; views: number | null; retention: number | null; share: number | null; fans: number | null; gap: number; advice: string }
export interface Verify { rows: VerifyRow[]; skipped: { name: string; why: string }[]; valid: number; enough: boolean; rho: number | null; top3: string; over: string[]; under: string[] }

export function verify(all: Tracked[], platform: Platform, series: string, w: Win, model: string): Verify {
  const skipped: Verify["skipped"] = [];
  const ok: { t: Tracked; v: Tracked["videos"][number]; score: number }[] = [];
  for (const t of all.filter((x) => !series || x.series === series)) {
    const v = t.videos.find((x) => x.platform === platform);
    if (!v) { skipped.push({ name: t.name, why: t.gone.includes(platform) ? "關聯的影片已不在平台資料中" : `尚未關聯 ${PLATFORM_NAME[platform]} 影片` }); continue; }
    const score = t.scores[model], a = v.windows[w];
    if (!v.early) skipped.push({ name: t.name, why: "預測時間晚於發布時間，不能算預測" });
    else if (score === null || score === undefined) skipped.push({ name: t.name, why: `沒有 ${model} 分數` });
    else if (!a.rankable) skipped.push({ name: t.name, why: `${WIN_LABEL[w]} ${a.state === "ok" ? a.note : a.state}` });
    else ok.push({ t, v, score });
  }
  const n = (k: ActualKey) => ok.map((x) => { const c = x.v.windows[w].cells[k]; return typeof c === "number" ? c : null; });
  const pred = ranks(ok.map((x) => x.score)) as number[], views = ranks(n("播放量")), retention = ranks(n("前3秒留存%")), share = ranks(n("每千次播放分享數")), fans = ranks(n("新增追蹤"));
  const big = Math.max(2, ok.length / 4);
  const rows = ok.map((x, i): VerifyRow => {
    const gap = (views[i] ?? pred[i]) - pred[i]; // 正＝實際比預測差（預測過高）
    const advice = gap >= big ? (retention[i] !== null && retention[i]! > pred[i] ? "預測過高，前 3 秒留不住人：先改開場" : "預測過高：檢查標題、封面與發布時段") : gap <= -big ? "預測過低：找出這支受歡迎的原因，沿用到下一支" : "預測接近，維持做法";
    return { t: x.t, at: x.v.at, score: x.score, pred: pred[i], views: views[i], retention: retention[i], share: share[i], fans: fans[i], gap: r2(gap), advice };
  }).sort((a, b) => a.pred - b.pred);
  const enough = ok.length >= MIN_VALID;
  const top = (k: "pred" | "views") => rows.filter((r) => r[k] !== null && r[k]! <= 3).map((r) => r.t.id);
  const hit = top("pred").filter((id) => top("views").includes(id)).length;
  return { rows, skipped, valid: ok.length, enough, rho: enough ? spearman(ok.map((x) => x.score), n("播放量")) : null, top3: enough ? `${hit}／${Math.min(3, rows.length)}` : "", over: rows.filter((r) => r.gap >= big).map((r) => r.t.name), under: rows.filter((r) => r.gap <= -big).map((r) => r.t.name) };
}

/** 模型改善建議：每滿 10 支產生一次，只存文字與相關係數，不改任何權重 */
export interface Advice { key: string; at: string; platform: Platform; series: string; model: string; count: number; rho: number | null; lines: string[]; works: string[] }
export function adviceFor(all: Tracked[], platform: Platform, series: string, model: string, now: string): Advice | null {
  const r = verify(all, platform, series, "h72", model);
  const count = Math.floor(r.valid / MIN_VALID) * MIN_VALID;
  if (!count) return null;
  // 固定取最早發布的前 N 支，之後的新作品不會混進同一次建議
  const rows = [...r.rows].sort((a, b) => a.at.localeCompare(b.at)).slice(0, count);
  const views = rows.map((x) => { const c = x.t.videos.find((v) => v.platform === platform)!.windows.h72.cells.播放量; return typeof c === "number" ? c : null; });
  const m = modelById(model), by = (m ? dimsOf(m) : DIMS.video).map((d) => ({ d, rho: spearman(rows.map((x) => x.t.dims[d.key] ?? null), views) })).filter((x) => x.rho !== null);
  const up = by.filter((x) => x.rho! >= 0.4).map((x) => `「${x.d.label}」與播放排名同方向（${x.rho}），可考慮提高權重`);
  const down = by.filter((x) => x.rho! <= 0).map((x) => `「${x.d.label}」與播放排名沒有正向關係（${x.rho}），可考慮降低權重`);
  return {
    key: `${platform}|${series}|${model}|${count}`, at: now, platform, series, model, count, rho: spearman(rows.map((x) => x.score), views), works: rows.map((x) => x.t.name),
    lines: [...(up.length || down.length ? [...up, ...down] : ["各項目與實際播放沒有明顯關係，先不調整權重"]), "這只是建議，正式權重沒有變動。若要改，請新增模型版本，並用之後的新影片驗證。"],
  };
}
