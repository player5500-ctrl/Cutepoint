// API（Meta）與 CSV 資料的統一檢視、數據品質檢查、短影音實驗比較、每週建議。純函式。
import { abnormal, actualHours, LATE_LIMIT_MIN, quality, RECENT_DAYS, statusOf, taipeiDay, targetAt, WIN_LABEL, type Platform, type Reel, type ReelStore, type Win } from "./reels.ts";
import { categoryOf, extractEpisode, type Category, type EpisodeRecord, type LatestPost, type SocialStore } from "./socialAnalytics.ts";

const taipeiAt = (iso: string) => new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
const cleanUrl = (u?: string) => (u ?? "").trim().replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
const urlId = (u?: string) => /\/(?:reel|reels|videos|p)\/([\w-]+)/i.exec(u ?? "")?.[1] ?? "";
const minutes = (a: string, b: string) => Math.abs(Date.parse(a.replace(" ", "T") + "Z") - Date.parse(b.replace(" ", "T") + "Z")) / 60000;

/** 同一支影片：平台相同，且影片／貼文 ID 或網址相同（不靠時間或標題猜） */
export function samePost(r: Reel, p: LatestPost): boolean {
  if (r.platform !== p.platform) return false;
  const csvId = /\|id:(.+)$/.exec(p.key)?.[1] ?? "";
  if (csvId && (csvId === r.videoId || csvId.endsWith(`_${r.videoId}`))) return true;
  if (p.url && r.url && cleanUrl(p.url) === cleanUrl(r.url)) return true;
  const a = urlId(p.url);
  return !!a && (a === r.videoId || a === urlId(r.url));
}

export interface Row {
  key: string;
  platform: Platform;
  at: string; // 台北 yyyy-mm-dd hh:mm
  title: string;
  url: string;
  category: Category;
  episode: string | null;
  reel?: Reel;
  post?: LatestPost;
  source: "API＋CSV" | "API" | "CSV";
  byTime?: boolean; // CSV 沒有 ID／網址，依公開時間（同平台、±2 分鐘、雙方都唯一）配對
  pending: boolean; // CSV 紀錄疑似同一支但無法確認 → 不另外計算
}

const bEpisode = (title: string) => {
  const b = /鳥有歪理|鳥生涼言/.test(title) ? /(?<![A-Za-z])B0*(\d{1,3})(?!\d)/.exec(title) : null;
  return b ? `B${b[1].padStart(2, "0")}` : null;
};
export const episodeOfText = (title: string) => extractEpisode(title) || bEpisode(title);
export const episodeOf = (r: Reel) => r.tags.episode || episodeOfText(r.title);

const captionKey = (t: string) => t.replace(/https?:\/\/\S+/g, "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 20);

/** 每支影片只出現一次；無法可靠配對但時間相近的 CSV 紀錄標「待確認」且不列入統計 */
export function unify(reels: Reel[], posts: LatestPost[]): { rows: Row[]; duplicates: LatestPost[] } {
  const used = new Set<string>();
  const duplicates: LatestPost[] = [];
  const sure = new Map(reels.map((r) => [r.id, posts.filter((p) => samePost(r, p))]));
  const taken = new Set([...sure.values()].flat().map((p) => p.key));
  // 時間配對：只用已確認公開時間的影片，且雙方都只有一個候選
  const open = reels.filter((r) => r.exactTime && !r.ignored && !sure.get(r.id)!.length);
  const free = posts.filter((p) => !taken.has(p.key) && p.format === "Reel");
  const timed = new Map<string, LatestPost>();
  // 先配同一分鐘，剩下的才放寬到 ±2 分鐘（避免連發三支時互相混淆）
  for (const tolerance of [0, 2]) {
    const near = (r: Reel, p: LatestPost) => r.platform === p.platform && minutes(taipeiAt(r.publishedAt), p.at) <= tolerance;
    const done = new Set([...timed.values()].map((p) => p.key));
    const rs = open.filter((r) => !timed.has(r.id));
    const ps = free.filter((p) => !done.has(p.key));
    for (const r of rs) {
      const c = ps.filter((p) => near(r, p));
      if (c.length === 1 && rs.filter((x) => near(x, c[0])).length === 1) timed.set(r.id, c[0]);
    }
  }
  const rows: Row[] = reels.map((r) => {
    const byTime = timed.get(r.id);
    const hits = byTime ? [byTime] : sure.get(r.id)!.filter((p) => !used.has(p.key));
    hits.forEach((p) => used.add(p.key));
    duplicates.push(...hits.slice(1));
    const post = hits[0];
    const title = r.title || post?.title || "";
    const episode = episodeOf(r) ?? post?.episode ?? null;
    return {
      key: r.id, platform: r.platform, at: taipeiAt(r.publishedAt), title, url: r.url || post?.url || "",
      category: categoryOf(title, episode, r.tags.category || post?.category), episode, reel: r, post,
      source: post ? "API＋CSV" : "API", pending: false, ...(byTime ? { byTime: true } : {}),
    };
  });
  const apiOnly = rows.filter((x) => !x.post);
  for (const p of posts) {
    if (used.has(p.key)) continue;
    const video = p.format === "Reel" || p.format === "其他";
    rows.push({
      key: p.key, platform: p.platform, at: p.at, title: p.title ?? "", url: p.url ?? "",
      category: categoryOf(p.title, p.episode, p.category), episode: p.episode, post: p, source: "CSV",
      pending: video && apiOnly.some((x) => x.platform === p.platform && minutes(x.at, p.at) <= 5),
    });
  }
  // 同一支片 FB 有集數、IG 沒寫（或相反）：文案開頭相同且集數只有一種時互相帶入
  const eps = new Map<string, Set<string>>();
  const bird = (x: Row) => x.category === "鳥事四起" || x.category === "鳥有歪理";
  for (const x of rows) if (x.episode && bird(x)) eps.set(captionKey(x.title), (eps.get(captionKey(x.title)) ?? new Set()).add(x.episode));
  for (const x of rows) {
    const k = captionKey(x.title);
    const found = eps.get(k);
    if (!x.episode && bird(x) && k.length >= 10 && found?.size === 1) x.episode = [...found][0];
  }
  return { rows: rows.sort((a, b) => b.at.localeCompare(a.at)), duplicates };
}

/** 把配對到的文案、分類、集數帶回 CSV 貼文（CSV 本身沒有文案欄） */
export function enrich(posts: LatestPost[], rows: Row[]): LatestPost[] {
  const by = new Map(rows.flatMap((x) => (x.post && x.reel ? [[x.post.key, x] as const] : [])));
  return posts.map((p) => {
    const x = by.get(p.key);
    return x ? { ...p, title: p.title || x.title, category: p.category || x.category, episode: p.episode ?? x.episode } : p;
  });
}

// 定義相同、可以互相核對的指標（FB 播放量與 CSV 瀏覽量定義不同，不比）
const COMPARABLE: { key: "views" | "reach" | "likes" | "comments" | "shares"; label: string; platforms: Platform[] }[] = [
  { key: "views", label: "瀏覽次數", platforms: ["IG"] },
  { key: "reach", label: "觸及", platforms: ["IG"] },
  { key: "likes", label: "按讚", platforms: ["FB", "IG"] },
  { key: "comments", label: "留言", platforms: ["FB", "IG"] },
  { key: "shares", label: "分享", platforms: ["FB", "IG"] },
];

export function sourceDiffs(rows: Row[]): string[] {
  const out: string[] = [];
  for (const { reel, post, platform, title } of rows) {
    if (!reel?.latest || !post) continue;
    // 剛發布的影片幾小時內就會差很多，不算異常
    if (Date.parse(reel.latest.at) - Date.parse(reel.publishedAt) < 72 * 3600_000) continue;
    const day = taipeiDay(reel.latest.at);
    const snap = post.snaps.find((s) => s.date === day);
    if (!snap) continue;
    for (const c of COMPARABLE) {
      const a = reel.latest.metrics[c.key];
      const b = snap[c.key];
      if (!c.platforms.includes(platform) || a === null || b === undefined) continue;
      if (Math.abs(a - b) > Math.max(3, Math.max(a, b) * 0.1)) out.push(`${platform} ${title.slice(0, 14) || reel.videoId} ${c.label}：API ${a}／CSV ${b}（${day}）`);
    }
  }
  return out;
}

export interface Issue {
  id: string;
  level: "error" | "warn" | "info";
  title: string;
  cause: string;
  impact: string;
  fix: string;
}

const names = (a: string[]) => `${a.slice(0, 5).join("、")}${a.length > 5 ? ` 等 ${a.length} 支` : ""}`;
// 清單上給人看的名稱：平台＋發布日期時間＋集數或文案開頭（不顯示內部代號）
const short = (r: { platform: string; title: string; at: string; episode: string | null }) =>
  `${r.platform} ${Number(r.at.slice(5, 7))}/${Number(r.at.slice(8, 10))} ${r.at.slice(11, 16)}${r.episode ? ` ${r.episode}` : ""} ${r.title.trim().slice(0, 14) || "（無文案）"}`;

export function qualityIssues(reelStore: ReelStore, rows: Row[], duplicates: LatestPost[], social: SocialStore, now: Date): Issue[] {
  const out: Issue[] = [];
  const add = (id: string, level: Issue["level"], title: string, cause: string, impact: string, fix: string) => out.push({ id, level, title, cause, impact, fix });
  const reels = Object.values(reelStore.reels).filter((r) => !r.ignored);
  // 開始追蹤前就過期的時點不可能抓到，不算缺失
  const since = Object.values(reelStore.reels).flatMap((r) => Object.values(r.snapshots).map((s) => s!.capturedAt)).sort()[0] ?? "";

  const odd = rows.filter((x) => x.reel && !x.reel.ignored && [...Object.values(x.reel.snapshots).map((s) => s!.metrics), ...(x.reel.latest ? [x.reel.latest.metrics] : [])].some(abnormal));
  if (odd.length) add("views0", "warn", `${odd.length} 支影片播放量 0 卻有觀看時間`, "Meta 回傳的指標互相矛盾。", "這些數字不列入排行。", `到 Meta 後台核對，必要時在影片卡片按「更正」：${names(odd.map(short))}`);

  let missing = 0;
  let late = 0;
  // 只看近期影片：更早的舊片快照已無法補抓，列出來只是雜訊
  const recent = reels.filter((r) => now.getTime() - Date.parse(r.publishedAt) <= RECENT_DAYS * 86400_000);
  for (const r of recent) for (const w of ["h24", "h72", "d7"] as Win[]) {
    const s = statusOf(r, w, now);
    if (s === "missing" && new Date(Date.parse(targetAt(r, w)) + LATE_LIMIT_MIN * 60_000).toISOString() >= since) missing++;
    if (s === "delayed" || s === "reference") late++;
  }
  if (missing || late) add("snapshots", "info", `近 ${RECENT_DAYS} 天影片：快照缺失 ${missing} 個、延遲或僅供參考 ${late} 個`, "擷取時間離目標超過 2 小時；通常是電腦沒開、排程沒執行或 Meta 限流。", "預設排行只列標準快照；缺失的不會用現在的累計值回填。", "確認 Windows 排程「Cutepoint短影音快照」為每小時一次，且發片後 1、3、7 天的時點電腦有開機。");

  const seen = new Map<string, string>();
  const dupVideo: string[] = [];
  for (const x of rows) {
    if (!x.reel || x.reel.ignored || !x.title) continue;
    const k = `${x.platform}|${x.title.replace(/\s+/g, "")}|${x.at.slice(0, 10)}`;
    if (seen.has(k)) dupVideo.push(short(x));
    else seen.set(k, x.key);
  }
  if (dupVideo.length || duplicates.length) add("duplicate", "warn", `疑似重複：影片 ${dupVideo.length} 筆、CSV 紀錄 ${duplicates.length} 筆`, "同一天同文案的影片，或多筆 CSV 紀錄指向同一支。", "重複的 CSV 紀錄不重算；重複影片可能分散成效。", `確認後對多餘的影片按「不追蹤這支」：${names(dupVideo)}`);

  const pending = rows.filter((x) => x.pending);
  if (pending.length) add("pending", "info", `${pending.length} 筆 CSV 紀錄待確認配對`, "CSV 沒有貼文 ID／網址，只有時間相近，無法確定是同一支。", "先不列入統計，避免重複計算。", "匯入 CSV 時保留「貼文編號」或「永久連結」欄，重新匯入即可配對。");

  const diffs = sourceDiffs(rows);
  if (diffs.length) add("diff", "warn", `API 與 CSV 有 ${diffs.length} 項數字差異`, "同一天但不同時刻擷取，或 Meta 後續修正。", "畫面以 API 為主，CSV 保留原值並標示來源。", diffs.slice(0, 5).join("；"));

  const noSeries = rows.filter((x) => !x.pending && !x.reel?.ignored && (x.reel || x.post?.format === "Reel") && x.category === "未分類");
  const noEp = rows.filter((x) => !x.pending && !x.reel?.ignored && (x.category === "鳥事四起" || x.category === "鳥有歪理") && !x.episode);
  if (noSeries.length || noEp.length) add("series", "info", `未分類 ${noSeries.length} 支、缺集數 ${noEp.length} 支`, "文案沒有系列名稱或集數。", "不會出現在對應系列的比較。", `到「影片系列分析」選分類，或在影片卡片「分類」填集數：${names([...noSeries, ...noEp].map(short))}`);

  const kind = reelStore.lastSync?.kind;
  if (kind === "token" || kind === "permission") add("token", "error", kind === "token" ? "Meta 權杖已失效" : "Meta 權限不足", "權杖過期、被撤銷或缺少權限。", "無法自動抓取新數據，舊資料保留。", "重新產生粉專權杖，更新 Vercel 環境變數後重新部署。");
  const rate = Object.entries(reelStore.lastSync?.platforms ?? {}).filter(([, v]) => Date.parse(v?.retryAfter ?? "") > now.getTime());
  if (rate.length) add("rate", "warn", `${rate.map(([k]) => k).join("、")} 遇到 Meta 呼叫限制`, "短時間內呼叫太多次。", "暫停該平台抓取，另一個平台不受影響。", "不用處理；時間到後下一次同步會自動重試。");
  if (!social.imports.length && !reels.length) add("empty", "info", "還沒有任何社群數據", "尚未同步也沒有匯入 CSV。", "無法分析。", "到「24H／72H／7天」按「立即同步」。");
  return out;
}

// ---------- 短影音實驗比較 ----------
export const DIMENSIONS = [
  ["category", "系列"], ["episode", "集數"], ["character", "主要角色"], ["plot", "劇情類型"], ["length", "影片長度"], ["opening", "開場方式"], ["firstLaugh", "第一個笑點"], ["tool", "Google Flow／Muse／其他"],
] as const;
export type Dimension = (typeof DIMENSIONS)[number][0];

const recordOf = (r: Reel, records: EpisodeRecord[]) =>
  records.find((x) => x.episode === episodeOf(r) && (categoryOf(r.title, null, r.tags.category) === "鳥事四起"));

/** 影片標籤：卡片手填優先，其次「集數紀錄」，都沒有就是空白 */
export function traits(r: Reel, records: EpisodeRecord[]): Record<Dimension, string> & { minutes: string } {
  const rec = recordOf(r, records);
  const len = r.lengthSec ?? (Number(rec?.lengthSec) || null);
  const laugh = r.tags.firstLaughSec ?? (rec?.firstLaughSec ? Number(rec.firstLaughSec) : null);
  return {
    category: categoryOf(r.title, episodeOf(r), r.tags.category),
    episode: episodeOf(r) ?? "",
    character: r.tags.character || rec?.character || "",
    plot: r.tags.plot || rec?.genre || "",
    length: len === null ? "" : len <= 12 ? "12 秒以內" : len <= 25 ? "13～25 秒" : "26 秒以上",
    opening: r.tags.opening || rec?.opening || "",
    firstLaugh: laugh === null || !Number.isFinite(laugh) ? "" : laugh <= 3 ? "3 秒內" : "3 秒後",
    tool: r.tags.tool,
    minutes: r.tags.productionTime || rec?.productionTime || "",
  };
}

const median = (a: (number | null | undefined)[]) => {
  const s = a.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return Math.round(m * 10) / 10;
};

export interface Group {
  name: string;
  n: number; // 有快照的支數
  nonStandard: number;
  values: { label: string; value: number | null }[];
  time: string;
}

/** 單一平台分組比較；任一組不足 3 支就不排名次（依名稱排列） */
export function compare(reels: Reel[], platform: Platform, dim: Dimension, records: EpisodeRecord[]): { groups: Group[]; ranked: boolean } {
  const map = new Map<string, Reel[]>();
  for (const r of reels) {
    if (r.platform !== platform || r.ignored || !(r.snapshots.h24 || r.snapshots.h72)) continue;
    const k = traits(r, records)[dim] || "未填";
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  const groups = [...map].map(([name, list]): Group => {
    const at = (w: Win) => list.map((r) => (r.snapshots[w]?.qualified && !abnormal(r.snapshots[w]!.metrics) ? r.snapshots[w]!.metrics : null));
    const base = list.map((r, i) => at("h72")[i] ?? at("h24")[i]); // 互動類取 72H，沒有才取 24H
    const pick = (k: "retention3s" | "avgWatchSec" | "completionRate" | "likes" | "comments" | "shares" | "newFollowers") => median(base.map((m) => m?.[k]));
    return {
      name,
      n: list.length,
      nonStandard: list.filter((r) => [r.snapshots.h24, r.snapshots.h72].some((s) => s && quality(s) !== "standard")).length,
      values: [
        { label: "24H 播放", value: median(at("h24").map((m) => m?.views)) },
        { label: "72H 播放", value: median(at("h72").map((m) => m?.views)) },
        { label: "前3秒留存%", value: pick("retention3s") },
        { label: "平均觀看秒", value: pick("avgWatchSec") },
        { label: "平均觀看%", value: median(base.map((m, i) => (m?.avgWatchSec != null && list[i].lengthSec ? (m.avgWatchSec / list[i].lengthSec!) * 100 : null))) },
        { label: "完播率%", value: pick("completionRate") },
        { label: "按讚", value: pick("likes") },
        { label: "留言", value: pick("comments") },
        { label: "分享", value: pick("shares") },
        { label: "新增追蹤", value: pick("newFollowers") },
      ],
      time: [...new Set(list.map((r) => traits(r, records).minutes).filter(Boolean))].join("、"),
    };
  });
  const ranked = groups.length > 1 && groups.every((g) => g.n >= 3);
  groups.sort((a, b) => (ranked ? (b.values[0].value ?? -1) - (a.values[0].value ?? -1) : a.name.localeCompare(b.name, "zh-TW")));
  return { groups, ranked };
}

// ---------- 每週智慧改善建議 ----------
export interface SmartInput {
  reels: Reel[];
  issues: { level: string; title: string }[];
  site: { sessions: number; calcUsers: number; lineSessions: number; inquiries: number | null } | null;
  now: Date;
}
export interface Smart {
  sections: { title: string; lines: string[] }[];
  actions: string[];
}

export function smartWeekly({ reels, issues, site, now }: SmartInput): Smart {
  const from = taipeiDay(new Date(now.getTime() - 14 * 86400_000).toISOString());
  const recent = reels.filter((r) => !r.ignored && taipeiDay(r.publishedAt) >= from);
  const best: string[] = [];
  const weak: string[] = [];
  const drop: string[] = [];
  const name = (r: Reel) => `${r.platform} ${episodeOf(r) ?? r.title.slice(0, 14) ?? r.videoId}`;
  for (const p of ["FB", "IG"] as const) {
    const got = recent.flatMap((r) => {
      const w: Win | null = r.snapshots.h72?.qualified ? "h72" : null;
      const m = w ? r.snapshots[w]!.metrics : null;
      return r.platform === p && m && m.views !== null && !abnormal(m) ? [{ r, m, w: w! }] : [];
    }).sort((a, b) => b.m.views! - a.m.views!);
    if (got.length < 3) {
      best.push(`${p}：近 14 天有 72H 快照的只有 ${got.length} 支，不足 3 支，不排名。`);
      continue;
    }
    const note = (x: (typeof got)[number]) => `${name(x.r)}（${WIN_LABEL[x.w]} 播放 ${x.m.views}，發布後 ${actualHours(x.r, x.w)} 小時擷取）`;
    best.push(`${p}：${note(got[0])}`);
    weak.push(`${p}：${note(got[got.length - 1])}`);
    const low = got.filter((x) => x.m.retention3s !== null).sort((a, b) => a.m.retention3s! - b.m.retention3s!)[0];
    if (low && low.m.retention3s! < 50) drop.push(`${name(low.r)}：前 3 秒留存 ${low.m.retention3s}%，開場可能沒抓住觀眾。`);
    const watch = got.flatMap((x) => (x.m.avgWatchSec !== null && x.r.lengthSec ? [{ r: x.r, pct: Math.round((x.m.avgWatchSec / x.r.lengthSec) * 100) }] : [])).sort((a, b) => a.pct - b.pct)[0];
    if (watch && watch.pct < 50) drop.push(`${name(watch.r)}：平均只看 ${watch.pct}%。`);
  }
  const reliable = issues.filter((i) => i.level !== "info");
  const business: string[] = [];
  if (!site) business.push("GA4 資料未取得，無法判斷。");
  else if (!site.sessions) business.push("本期沒有工作階段資料，原因需另行確認。");
  else {
    if (site.calcUsers && !site.lineSessions && !site.inquiries) business.push(`有 ${site.calcUsers} 人試算，但沒有 LINE 點擊或正式詢價。`);
    if (!site.calcUsers) business.push("本期沒有人完成有效試算。");
    if (!business.length) business.push(`試算 ${site.calcUsers} 人、LINE 點擊 ${site.lineSessions} 個工作階段、正式詢價 ${site.inquiries ?? "未取得"} 筆（各自統計，不是同一批人）。`);
  }
  const next = drop.length ? "下一週測試開場：前 1 秒直接給衝突或誇張表情，做兩版比較。" : "下一週固定同一角色、同長度，只改開場方式做兩版比較（目前資料不足以指定方向）。";
  const actions = [
    reliable.length ? `先處理數據問題：${reliable[0].title}` : "維持每天自動同步，不需手動補資料。",
    next,
    site?.calcUsers && !site.lineSessions && !site.inquiries ? "用手機走一次試算→加LINE／取得正式報價，確認按鈕好找、能送出。" : "每支貼文都用「發文助手」的追蹤網址，才知道是哪支帶來詢價。",
  ];
  return {
    actions,
    sections: [
      { title: "1. 數據是否可靠", lines: reliable.length ? [`有 ${reliable.length} 項需要注意：${reliable.map((i) => i.title).join("；")}`] : ["沒有發現明顯異常。"] },
      { title: "2. 本週成效較佳", lines: best },
      { title: "3. 需要改善", lines: weak.length ? weak : ["樣本不足，不指名。"] },
      { title: "4. 最大的觀眾流失問題", lines: drop.length ? drop.slice(0, 2) : ["留存／觀看時間資料不足，無法判斷。"] },
      { title: "5. 下一週值得測試的方向", lines: [next, "內容配置（初期測試）：鳥事四起 40%／鳥有歪理 20%／3D商品與作品案例 30%／試算及詢價導流 10%。"] },
      { title: "6. 網站商業轉換", lines: business },
      { title: "7. 三項優先行動", lines: actions.map((a, i) => `(${i + 1}) ${a}`) },
    ],
  };
}

export const smartText = (s: Smart, today: string) => [`# 萌點每週改善建議（${today}）`, ...s.sections.flatMap((x) => ["", `## ${x.title}`, ...x.lines.map((l) => `- ${l}`)])].join("\n");
