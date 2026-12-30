// 社群 / GA 分析的純函式與共用型別（前後端共用，刻意零相依）。
// 為了能用 Node 直接跑 `npm run check:analytics`，本檔只用可被「直接剝除型別」的 TS 語法
// （不用 enum / namespace / 參數屬性），也不 import 任何其他檔案。
// ponytail: 這裡集中放日期、來源分類、UTM、集數辨識、CSV、洞察、健康檢查、週報；
// 日後若檔案過大，再依「GA 端／貼文端」拆成兩檔即可。

// ============================================================
// 一、日期（一律台灣時區 Asia/Taipei）
// ============================================================
export const TZ = "Asia/Taipei";
export const PROD_HOST = "cutepoint.vercel.app";

export function taipeiDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isDateStr(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// 含頭含尾的天數
export function daysBetween(start: string, end: string): number {
  const [y1, m1, d1] = start.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1;
}

export function listDates(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 400; d = shiftDate(d, 1)) out.push(d);
  return out;
}

export type RangeKey = "today" | "7d" | "30d" | "custom";

export interface Period {
  key: RangeKey;
  start: string; // yyyy-mm-dd（台北日曆日）
  end: string;
  days: number;
  prevStart: string; // 緊接在前、同長度的比較期間
  prevEnd: string;
  provisional: boolean; // 期間包含今天 → 今日資料 GA4 尚未處理完，標示暫定
  label: string;
}

export function fmtRange(start: string, end: string): string {
  return start === end ? start.replace(/-/g, "/") : `${start.replace(/-/g, "/")}～${end.replace(/-/g, "/")}`;
}

function makePeriod(key: RangeKey, start: string, end: string, today: string, label: string): Period {
  const days = daysBetween(start, end);
  return {
    key,
    start,
    end,
    days,
    prevStart: shiftDate(start, -days),
    prevEnd: shiftDate(start, -1),
    provisional: end >= today,
    label,
  };
}

// 7d／30d 只含完整日（到昨天為止），比較期間為緊接在前的同長度完整日
export function resolvePeriod(
  key: string | null | undefined,
  custom?: { start?: string | null; end?: string | null },
  now: Date = new Date()
): Period {
  const today = taipeiDate(now);
  if (key === "today") return makePeriod("today", today, today, today, "今天");
  if (key === "30d") return makePeriod("30d", shiftDate(today, -30), shiftDate(today, -1), today, "最近 30 個完整日");
  if (key === "custom" && isDateStr(custom?.start) && isDateStr(custom?.end)) {
    const end = custom.end > today ? today : custom.end;
    let start = custom.start;
    if (start > end) start = end;
    if (daysBetween(start, end) > 366) start = shiftDate(end, -365);
    return makePeriod("custom", start, end, today, fmtRange(start, end));
  }
  return makePeriod("7d", shiftDate(today, -7), shiftDate(today, -1), today, "最近 7 個完整日");
}

// 週報用：最近 7 個完整日（7daysAgo～yesterday），比較期間 14daysAgo～8daysAgo
export function weeklyPeriod(now: Date = new Date()): Period {
  const today = taipeiDate(now);
  const p = makePeriod("custom", shiftDate(today, -7), shiftDate(today, -1), today, "最近 7 個完整日");
  return p;
}

// ============================================================
// 二、共用型別（GA 回應）
// ============================================================
export interface EventStat {
  events: number; // 事件總次數
  users: number; // 不重複使用者
  sessions: number; // 有此事件的工作階段
}

export interface Totals {
  users: number;
  pageViews: number;
  sessions: number;
  calc: EventStat;
  line: EventStat;
  inquiry: EventStat;
}

export interface Funnel {
  sessions: number; // 進站
  productSessions: number; // 看過商品／作品頁
  calcPageSessions: number; // 進入試算頁
  calcSessions: number; // 有效試算
  ctaSessions: number; // LINE 點擊或正式詢價（去重）
  lineSessions: number;
  inquirySessions: number;
}

export type ChannelKey =
  | "facebook"
  | "instagram"
  | "line"
  | "google_organic"
  | "direct"
  | "referral"
  | "paid"
  | "other";

export const CHANNEL_LABEL: Record<ChannelKey, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  line: "LINE",
  google_organic: "Google 自然搜尋",
  direct: "直接流量",
  referral: "推薦連結",
  paid: "付費流量",
  other: "其他／未分類",
};

export interface ChannelRow {
  key: ChannelKey;
  label: string;
  sessions: number;
}

export interface FbCampaignRow {
  name: string;
  sessions: number;
  inquiries: number;
  conversionRate: number | null; // 詢價事件 ÷ 工作階段；工作階段為 0 → null（無資料）
}

export interface FbContentRow {
  name: string;
  episode: string | null;
  sessions: number;
  inquiries: number;
  lineClicks: number;
  calcSessions: number;
}

export interface FbTrendRow {
  date: string; // yyyymmdd
  sessions: number;
  inquiries: number;
  lineClicks: number;
}

export interface SocialAnalytics {
  sessions: number;
  organicSessions: number;
  paidSessions: number;
  otherSessions: number;
  inquiries: number; // submit_inquiry 事件數
  lineClicks: number; // click_line 事件數
  calculatePrice: number; // calculate_price 事件數
  calcSessions: number; // 有試算的工作階段
  lineSessions: number;
  inquirySessions: number;
  conversionRate: number | null; // 有詢價的工作階段 ÷ 導入工作階段（同為工作階段口徑）
  hasUtm: boolean;
  sources: { source: string; sessions: number }[];
  topCampaigns: FbCampaignRow[];
  topContents: FbContentRow[];
  trend: FbTrendRow[];
}

export interface EpisodeRow {
  episode: string; // EP05
  fbSessions: number;
  igSessions: number;
  calcSessions: number;
  lineSessions: number;
  inquirySessions: number;
}

export interface UtmQuality {
  socialSessions: number;
  noCampaign: number; // 社群導入但沒有 utm_campaign
  noContent: number; // 社群導入但沒有 utm_content（沒有貼文代號）
  campaigns: { name: string; sessions: number }[];
  inconsistent: string[][]; // 正規化後相同、寫法不同的活動名稱
  oddMedium: { label: string; sessions: number }[]; // 有 UTM 但 medium 不在慣用清單
}

export interface HostRow {
  host: string;
  sessions: number;
}

export interface CutepointAnalytics {
  period: Period;
  timeZone: string | null; // GA4 資源回報的時區
  todayUsers: number;
  totals: Totals;
  prev: Totals;
  funnel: Funnel;
  channels: ChannelRow[];
  topPages: { path: string; views: number }[];
  sources: { source: string; sessions: number }[];
  topEvents: { name: string; count: number }[];
  trend: { date: string; users: number | null; views: number | null }[]; // null = GA4 沒有該日資料
  trendGaDays: number; // GA 實際回傳的日期數（用來檢查日期範圍）
  facebook: SocialAnalytics;
  instagram: SocialAnalytics;
  episodes: EpisodeRow[];
  utmQuality: UtmQuality;
  hosts: HostRow[];
  backendInquiries: number | null; // 後端確認成功建立的詢價單數（無法讀取為 null）
  prevBackendInquiries?: number | null;
  adminTraffic?: { views: number; sessions: number } | null; // 已排除的 /admin 流量（查核用）
  fetchedAt: string;
}

// API 回應狀態：ok 正常／stale 用快取／error 更新失敗／not_configured 未設定
export type ApiStatus = "ok" | "stale" | "error" | "not_configured";

// ============================================================
// 三、數字與來源分類
// ============================================================
// 百分比（一位小數）；分母無效 → null，由畫面顯示「—」，不當成 0%
export function rate(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(denominator) || denominator <= 0) return null;
  const r = (numerator / denominator) * 100;
  return Number.isFinite(r) ? Math.round(r * 10) / 10 : null;
}

export function pctChange(cur: number, prev: number): number | null {
  if (!Number.isFinite(prev) || prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

export function median(nums: number[]): number | null {
  const v = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

// Facebook：facebook / m.facebook.com / l.facebook.com / fb / fb.me / Meta 廣告 / Messenger / Audience Network
export function isFacebookSource(source: string): boolean {
  const s = source.toLowerCase().trim();
  if (!s) return false;
  if (s.includes("facebook")) return true;
  if (s === "fb" || s === "fb.me" || s.startsWith("fb.") || s.includes("fbclid")) return true;
  if (
    s === "meta" ||
    s.startsWith("meta_") ||
    s.startsWith("meta-") ||
    s.includes("meta ads") ||
    s.includes("metaads")
  ) {
    return true;
  }
  if (s === "messenger" || s.includes("messenger.com")) return true;
  if (s === "an" || s === "audience_network") return true;
  return false;
}

// Instagram：instagram / l.instagram.com / ig
export function isInstagramSource(source: string): boolean {
  const s = source.toLowerCase().trim();
  return s === "ig" || s.includes("instagram");
}

export function isLineSource(source: string): boolean {
  const s = source.toLowerCase().trim();
  return s === "line" || s === "lin.ee" || s === "line.me" || s.endsWith(".line.me") || s.includes("line.naver");
}

type MediumChannel = "organic" | "paid" | "other";

// utm_medium 分類：organic_social / social → 自然貼文；paid_social / cpc → 付費廣告
export function classifyFbMedium(medium: string): MediumChannel {
  const m = medium.toLowerCase().trim();
  if (!m) return "other";
  if (
    m.includes("paid") ||
    m === "cpc" ||
    m === "ppc" ||
    m === "cpm" ||
    m === "cpv" ||
    m === "display" ||
    m.includes("ads")
  ) {
    return "paid";
  }
  if (
    m.includes("organic") ||
    m === "social" ||
    m === "referral" ||
    m === "(none)" ||
    m === "post" ||
    m === "social_post"
  ) {
    return "organic";
  }
  return "other";
}

// GA4 以 (not set) / (direct) 等佔位字串表示無值
// GA4 對沒有 UTM 的工作階段會填入 (referral)／(organic)／(direct) 等預設值，都視為「未標記」
const PLACEHOLDERS = new Set(["(not set)", "(direct)", "(none)", "(other)", "(organic)", "(referral)", "not set", ""]);
export function isSetValue(v: string): boolean {
  return !PLACEHOLDERS.has(v.toLowerCase().trim());
}

// 工作階段來源 → 八大類（不可辨識者歸「其他／未分類」，保留原始來源另行列出）
export function classifyChannel(source: string, medium: string): ChannelKey {
  if (isFacebookSource(source)) return "facebook";
  if (isInstagramSource(source)) return "instagram";
  if (isLineSource(source)) return "line";
  const s = source.toLowerCase().trim();
  const m = medium.toLowerCase().trim();
  if (classifyFbMedium(m) === "paid") return "paid";
  if (s.includes("google") && m === "organic") return "google_organic";
  if ((s === "(direct)" || s === "") && (m === "(none)" || m === "(not set)" || m === "")) return "direct";
  if (m === "referral") return "referral";
  return "other";
}

// ============================================================
// 四、集數辨識與一鍵 UTM
// ============================================================
// EP05 / ep.5 / EP_05 / 第5集 → "EP05"；認不出來回傳 null（不硬猜）
export function extractEpisode(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) {
    if (!t) continue;
    const m = /(?:^|[^a-z])ep[\s._-]*0*(\d{1,3})(?!\d)/i.exec(t) ?? /第\s*0*(\d{1,3})\s*集/.exec(t);
    if (m) return `EP${m[1].padStart(2, "0")}`;
  }
  return null;
}

export interface UtmActivity {
  key: string; // utm_campaign
  label: string;
  suffix: string; // 附加在貼文代號後（utm_content）
  needsCode: boolean;
  codeHint: string;
}

export const UTM_ACTIVITIES: UtmActivity[] = [
  { key: "bird_drama", label: "鳥事四起", suffix: "reel", needsCode: true, codeHint: "集數，例如 EP05" },
  { key: "bird_logic", label: "鳥有歪理", suffix: "reel", needsCode: true, codeHint: "集數，例如 EP01 或 B01" },
  { key: "pet_figure", label: "3D公仔", suffix: "post", needsCode: true, codeHint: "貼文代號，例如 cat01" },
  { key: "showcase", label: "作品展示", suffix: "post", needsCode: true, codeHint: "貼文代號，例如 work12" },
  { key: "bio", label: "個人檔案連結", suffix: "", needsCode: false, codeHint: "不需填寫" },
  { key: "promo", label: "行銷活動", suffix: "post", needsCode: true, codeHint: "活動代號，例如 xmas" },
  { key: "general", label: "一般貼文（未分類）", suffix: "post", needsCode: true, codeHint: "貼文代號，例如 20261216" },
];

// 貼文代號 → 小寫、無空白、可放進網址的代號
export function slugCode(input: string): string {
  const raw = input.trim();
  if (/^ep[\s._-]*\d+$/i.test(raw)) return `ep${raw.replace(/\D/g, "").padStart(2, "0")}`;
  return raw
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .slice(0, 60);
}

export interface UtmResult {
  url?: string;
  error?: string;
  note?: string;
}

// 自動處理網址編碼、既有網址參數、重複或舊的 UTM（一律先清掉再寫入）
export function buildUtmUrl(opts: {
  base?: string;
  platform: "facebook" | "instagram";
  activity: string;
  code?: string;
  kind?: "reel" | "post" | "story"; // 覆寫 utm_content 結尾（限時動態用 story）
  variant?: Variant; // A/B 測試版本 → ep11_reel_b
}): UtmResult {
  const act = UTM_ACTIVITIES.find((a) => a.key === opts.activity);
  if (!act) return { error: "請選擇活動" };
  let url: URL;
  try {
    url = new URL((opts.base ?? "").trim() || `https://${PROD_HOST}/`);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
  } catch {
    return { error: "網址格式不正確（需以 https:// 開頭）" };
  }

  let content: string;
  if (!act.needsCode) {
    content = "bio";
  } else {
    const slug = slugCode(opts.code ?? "");
    if (!slug) return { error: `請輸入${act.codeHint}` };
    const suffix = opts.kind ?? act.suffix;
    const bare = slug.replace(/_(reel|post|story)(_[ab])?$/, ""); // 避免 ep05_reel_story、post_post
    content = [bare, suffix, opts.variant?.toLowerCase()].filter(Boolean).join("_");
  }

  for (const k of [...url.searchParams.keys()]) {
    if (k.toLowerCase().startsWith("utm_")) url.searchParams.delete(k);
  }
  url.searchParams.set("utm_source", opts.platform);
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", act.key);
  url.searchParams.set("utm_content", content);

  let note: string | undefined;
  if (!act.needsCode) note = "共用個人檔案網址不會歸因到單一集或單一貼文。";
  else if (opts.platform === "instagram") note = "IG 貼文內文的網址無法點擊，請放在限時動態連結貼紙。";
  return { url: url.toString(), note };
}

// ============================================================
// 四之二、發文助手：貼上文案 → 自動辨識 → 產生各平台完整文案與追蹤網址
// ============================================================
const OWN_URL_RE = new RegExp(`https?://(?:www\\.)?${PROD_HOST.replace(/\./g, "\\.")}[^\\s<>"'）)」]*`, "gi");

export function detectActivity(text: string): { activity: string; episode: string | null; recognized: boolean } {
  const episode = extractEpisode(text);
  // 先判斷鳥有歪理（含舊名）：它的集數也可能寫成 B01
  if (/鳥有歪理|鳥生涼言/.test(text)) {
    const b = /(?<![A-Za-z])B0*(\d{1,3})(?!\d)/.exec(text);
    return { activity: "bird_logic", episode: episode ?? (b ? `B${b[1].padStart(2, "0")}` : null), recognized: true };
  }
  if (episode || /鳥事四起|鸚鵡日常|鳥家族/.test(text)) return { activity: "bird_drama", episode, recognized: true };
  if (/公仔|寵物|毛孩|客製/.test(text)) return { activity: "pet_figure", episode: null, recognized: true };
  if (/作品|展示|完成品/.test(text)) return { activity: "showcase", episode: null, recognized: true };
  if (/優惠|活動|限時|折扣|抽獎|免運/.test(text)) return { activity: "promo", episode: null, recognized: true };
  return { activity: "general", episode: null, recognized: false };
}

// 移除文案中既有的本站網址（含舊 UTM），並回傳第一個本站網址的落地頁（保留非 UTM 參數）
export function stripOwnLinks(text: string): { text: string; landing: string | null } {
  let landing: string | null = null;
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    const found = line.match(OWN_URL_RE);
    if (!found) {
      kept.push(line);
      continue;
    }
    if (!landing) {
      try {
        const u = new URL(found[0]);
        for (const k of [...u.searchParams.keys()]) if (k.toLowerCase().startsWith("utm_")) u.searchParams.delete(k);
        landing = u.toString();
      } catch {
        /* 壞網址直接丟掉 */
      }
    }
    const rest = line.replace(OWN_URL_RE, "").trim();
    // 只剩「👉」「立即試算：」這類導語就整行移除；有實質內容的保留
    if (rest.replace(/[\p{P}\p{S}\s]/gu, "").length > 12) kept.push(rest);
  }
  return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(), landing };
}

export interface PostPack {
  error?: string;
  episode: string | null;
  activity: string;
  activityLabel: string;
  recognized: boolean; // 活動類型是否由文案自動辨識（false = 歸入「一般貼文」）
  fbText: string;
  fbUrl: string;
  igText: string;
  storyUrl: string;
  bioUrl: string;
  notes: string[];
}

export function composePost(opts: {
  text: string;
  episode?: string; // 手動指定（選填）
  activity?: string; // 手動指定（選填）
  variant?: Variant; // 手動指定 A/B 版本（選填）
  today?: string;
}): PostPack {
  const empty: PostPack = { episode: null, activity: "general", activityLabel: "", recognized: false, fbText: "", fbUrl: "", igText: "", storyUrl: "", bioUrl: "", notes: [] };
  const raw = opts.text.trim();
  if (!raw) return { ...empty, error: "請貼上貼文文案" };

  const det = detectActivity(raw);
  const manualEp = opts.episode?.trim() ? extractEpisode(opts.episode) ?? extractEpisode(`EP${opts.episode.replace(/\D/g, "")}`) : null;
  const activity = opts.activity || det.activity;
  const episode = manualEp ?? det.episode;
  const act = UTM_ACTIVITIES.find((a) => a.key === activity) ?? UTM_ACTIVITIES[UTM_ACTIVITIES.length - 1];
  const recognized = opts.activity ? true : det.recognized;

  const { text, landing } = stripOwnLinks(raw);
  if (!text) return { ...empty, error: "文案只有網址，請貼上完整文案" };

  // 代號：有集數用集數；沒有就用日期（不要求使用者填寫）
  const day = (opts.today ?? taipeiDate()).replace(/-/g, "");
  const code = (activity === "bird_drama" || activity === "bird_logic") && episode ? episode : day;
  const variant = opts.variant ?? extractVariant(raw) ?? undefined;
  const make = (platform: "facebook" | "instagram", kind?: "reel" | "post" | "story") =>
    buildUtmUrl({ base: landing ?? undefined, platform, activity, code, kind, variant });

  const isReel = /reel|短影音|短劇|影片|第\s*\d+\s*集|ep[\s._-]*\d+/i.test(raw);
  const kind = isReel ? "reel" : "post";
  const fb = make("facebook", kind);
  const story = make("instagram", "story");
  const bio = buildUtmUrl({ platform: "instagram", activity: "bio" });
  if (fb.error || story.error || bio.error) return { ...empty, error: fb.error ?? story.error ?? bio.error };

  const notes: string[] = [];
  if (!recognized) notes.push("未辨識活動類型，已歸入「一般貼文」；成效仍可追蹤，但不會歸到特定系列。");
  if (activity === "bird_drama" && !episode) notes.push("未辨識集數，GA4 會顯示為「未辨識集數」。文案加上「EP05」或「第5集」即可自動辨識。");
  if (landing) notes.push("沿用文案中原有的網址落地頁，並已清除舊的追蹤參數。");

  // IG 貼文內文的網址無法點擊：文案不放網址，只加一句導引到個人檔案（文案已有導引就不重複）
  const igHint = /連結在|link in bio|個人檔案|簡介|bio/i.test(text) ? "" : "\n\n🔗 連結在個人檔案（bio）";

  return {
    episode,
    activity,
    activityLabel: act.label,
    recognized,
    fbText: `${text}\n\n👉 立即試算公仔價格：${fb.url}`,
    fbUrl: fb.url!,
    igText: `${text}${igHint}`,
    storyUrl: story.url!,
    bioUrl: bio.url!,
    notes,
  };
}

// ============================================================
// 五、GA 報表 → 統計（server 與測試共用）
// ============================================================
export interface Ga4Row {
  dimensionValues?: { value?: string }[];
  metricValues?: { value?: string }[];
}
export interface Ga4Report {
  rows?: Ga4Row[];
}

const num = (v?: string) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const dim = (r: Ga4Row, i: number) => r.dimensionValues?.[i]?.value ?? "";
const met = (r: Ga4Row, i: number) => num(r.metricValues?.[i]?.value);

export const KEY_EVENTS = ["view_calculator", "calculate_price", "click_line", "submit_inquiry", "open_inquiry"];

// 關鍵事件報表：維度 eventName；指標 eventCount、activeUsers、sessions
export function parseEventStats(rep: Ga4Report): Record<string, EventStat> {
  const out: Record<string, EventStat> = {};
  for (const r of rep.rows ?? []) {
    out[dim(r, 0)] = { events: met(r, 0), users: met(r, 1), sessions: met(r, 2) };
  }
  return out;
}

export const emptyStat = (): EventStat => ({ events: 0, users: 0, sessions: 0 });

export function buildTotals(totalsRep: Ga4Report, eventsRep: Ga4Report): Totals {
  const ev = parseEventStats(eventsRep);
  const row = totalsRep.rows?.[0];
  return {
    users: row ? met(row, 0) : 0,
    pageViews: row ? met(row, 1) : 0,
    sessions: row ? met(row, 2) : 0,
    calc: ev["calculate_price"] ?? emptyStat(),
    line: ev["click_line"] ?? emptyStat(),
    inquiry: ev["submit_inquiry"] ?? emptyStat(),
  };
}

// 工作階段報表欄位：sessionSource, sessionMedium, sessionCampaignName, sessionManualAdContent；指標 sessions
export function buildChannels(sessionsRep: Ga4Report): ChannelRow[] {
  const map = new Map<ChannelKey, number>();
  for (const r of sessionsRep.rows ?? []) {
    const k = classifyChannel(dim(r, 0), dim(r, 1));
    map.set(k, (map.get(k) ?? 0) + met(r, 0));
  }
  return (Object.keys(CHANNEL_LABEL) as ChannelKey[])
    .map((key) => ({ key, label: CHANNEL_LABEL[key], sessions: map.get(key) ?? 0 }))
    .filter((c) => c.sessions > 0)
    .sort((a, b) => b.sessions - a.sessions);
}

const normName = (s: string) => s.toLowerCase().replace(/[\s_\-.]+/g, "");
const KNOWN_MEDIUM = new Set(["social", "organic_social", "paid_social", "cpc"]);
const PROFILE_CAMPAIGN = /^(bio|profile)$/i;

export function buildUtmQuality(sessionsRep: Ga4Report): UtmQuality {
  let socialSessions = 0;
  let noCampaign = 0;
  let noContent = 0;
  const campaigns = new Map<string, number>();
  const odd = new Map<string, number>();
  for (const r of sessionsRep.rows ?? []) {
    const source = dim(r, 0);
    if (!isFacebookSource(source) && !isInstagramSource(source)) continue;
    const medium = dim(r, 1);
    const campaign = dim(r, 2);
    const content = dim(r, 3);
    const s = met(r, 0);
    socialSessions += s;
    if (!isSetValue(campaign)) noCampaign += s;
    else {
      campaigns.set(campaign, (campaigns.get(campaign) ?? 0) + s);
      if (!KNOWN_MEDIUM.has(medium.toLowerCase().trim())) {
        const label = `${source} / ${medium || "(none)"}`;
        odd.set(label, (odd.get(label) ?? 0) + s);
      }
    }
    // 個人檔案固定連結（campaign = bio／profile）本來就不對應單一貼文，不算「未標記貼文」
    if (!isSetValue(content) && !PROFILE_CAMPAIGN.test(campaign.trim())) noContent += s;
  }
  const groups = new Map<string, string[]>();
  for (const name of campaigns.keys()) {
    const k = normName(name);
    groups.set(k, [...(groups.get(k) ?? []), name]);
  }
  return {
    socialSessions,
    noCampaign,
    noContent,
    campaigns: [...campaigns.entries()].map(([name, sessions]) => ({ name, sessions })).sort((a, b) => b.sessions - a.sessions),
    inconsistent: [...groups.values()].filter((g) => g.length > 1),
    oddMedium: [...odd.entries()].map(([label, sessions]) => ({ label, sessions })).sort((a, b) => b.sessions - a.sessions),
  };
}

// 社群事件報表欄位：sessionSource, sessionCampaignName, sessionManualAdContent, eventName；指標 eventCount, sessions
export function buildSocial(
  sessionsRep: Ga4Report,
  eventsRep: Ga4Report,
  trendSessionsRep: Ga4Report,
  trendEventsRep: Ga4Report,
  allDates: string[],
  match: (source: string) => boolean = isFacebookSource
): SocialAnalytics {
  let sessions = 0;
  let organicSessions = 0;
  let paidSessions = 0;
  let otherSessions = 0;
  let hasUtm = false;

  const sourceMap = new Map<string, number>();
  const campaignSessions = new Map<string, number>();
  const contentSessions = new Map<string, number>();

  for (const r of sessionsRep.rows ?? []) {
    const source = dim(r, 0);
    if (!match(source)) continue;
    const medium = dim(r, 1);
    const campaign = dim(r, 2);
    const content = dim(r, 3);
    const s = met(r, 0);
    sessions += s;
    const channel = classifyFbMedium(medium);
    if (channel === "organic") organicSessions += s;
    else if (channel === "paid") paidSessions += s;
    else otherSessions += s;
    sourceMap.set(source, (sourceMap.get(source) ?? 0) + s);
    if (isSetValue(campaign)) {
      hasUtm = true;
      campaignSessions.set(campaign, (campaignSessions.get(campaign) ?? 0) + s);
    }
    if (isSetValue(content)) {
      hasUtm = true;
      contentSessions.set(content, (contentSessions.get(content) ?? 0) + s);
    }
  }

  let inquiries = 0;
  let lineClicks = 0;
  let calculatePrice = 0;
  let calcSessions = 0;
  let lineSessions = 0;
  let inquirySessions = 0;
  const campaignInquiries = new Map<string, number>();
  const contentInquiries = new Map<string, number>();
  const contentLineClicks = new Map<string, number>();
  const contentCalcSessions = new Map<string, number>();

  for (const r of eventsRep.rows ?? []) {
    const source = dim(r, 0);
    if (!match(source)) continue;
    const campaign = dim(r, 1);
    const content = dim(r, 2);
    const eventName = dim(r, 3);
    const c = met(r, 0);
    const sess = met(r, 1);
    if (eventName === "submit_inquiry") {
      inquiries += c;
      inquirySessions += sess;
      if (isSetValue(campaign)) campaignInquiries.set(campaign, (campaignInquiries.get(campaign) ?? 0) + c);
      if (isSetValue(content)) contentInquiries.set(content, (contentInquiries.get(content) ?? 0) + c);
    } else if (eventName === "click_line") {
      lineClicks += c;
      lineSessions += sess;
      if (isSetValue(content)) contentLineClicks.set(content, (contentLineClicks.get(content) ?? 0) + c);
    } else if (eventName === "calculate_price") {
      calculatePrice += c;
      calcSessions += sess;
      if (isSetValue(content)) contentCalcSessions.set(content, (contentCalcSessions.get(content) ?? 0) + sess);
    }
  }

  const topCampaigns: FbCampaignRow[] = [...campaignSessions.entries()]
    .map(([name, s]) => {
      const inq = campaignInquiries.get(name) ?? 0;
      return { name, sessions: s, inquiries: inq, conversionRate: rate(inq, s) };
    })
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 5);

  const topContents: FbContentRow[] = [...contentSessions.entries()]
    .map(([name, s]) => ({
      name,
      episode: extractEpisode(name),
      sessions: s,
      inquiries: contentInquiries.get(name) ?? 0,
      lineClicks: contentLineClicks.get(name) ?? 0,
      calcSessions: contentCalcSessions.get(name) ?? 0,
    }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 10);

  const trendMap = new Map<string, FbTrendRow>();
  const ensure = (date: string) => {
    let row = trendMap.get(date);
    if (!row) {
      row = { date, sessions: 0, inquiries: 0, lineClicks: 0 };
      trendMap.set(date, row);
    }
    return row;
  };
  for (const d of allDates) ensure(d);
  for (const r of trendSessionsRep.rows ?? []) {
    if (!match(dim(r, 1))) continue;
    ensure(dim(r, 0)).sessions += met(r, 0);
  }
  for (const r of trendEventsRep.rows ?? []) {
    if (!match(dim(r, 1))) continue;
    const row = ensure(dim(r, 0));
    const eventName = dim(r, 2);
    if (eventName === "submit_inquiry") row.inquiries += met(r, 0);
    else if (eventName === "click_line") row.lineClicks += met(r, 0);
  }

  return {
    sessions,
    organicSessions,
    paidSessions,
    otherSessions,
    inquiries,
    lineClicks,
    calculatePrice,
    calcSessions,
    lineSessions,
    inquirySessions,
    // 分子分母同為「工作階段」口徑，不混用事件次數
    conversionRate: rate(inquirySessions, sessions),
    hasUtm,
    sources: [...sourceMap.entries()]
      .map(([source, s]) => ({ source, sessions: s }))
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 5),
    topCampaigns,
    topContents,
    trend: [...trendMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export const UNKNOWN_EPISODE = "未辨識集數";
const isBirdCampaign = (c: string) => /bird.?drama/i.test(c);

// 《鳥事四起》集數：以 utm_content（或活動名稱）辨識集數；認不出集數的不歸類
export function buildEpisodes(sessionsRep: Ga4Report, eventsRep: Ga4Report): EpisodeRow[] {
  const map = new Map<string, EpisodeRow>();
  const row = (ep: string) => {
    let x = map.get(ep);
    if (!x) {
      x = { episode: ep, fbSessions: 0, igSessions: 0, calcSessions: 0, lineSessions: 0, inquirySessions: 0 };
      map.set(ep, x);
    }
    return x;
  };
  for (const r of sessionsRep.rows ?? []) {
    const source = dim(r, 0);
    if (/bird.?logic/i.test(dim(r, 2))) continue;
    // 活動是《鳥事四起》但認不出集數 → 歸入「未辨識集數」，不丟棄也不算 0
    const ep = extractEpisode(dim(r, 3)) ?? (isBirdCampaign(dim(r, 2)) ? UNKNOWN_EPISODE : null);
    if (!ep) continue;
    if (isFacebookSource(source)) row(ep).fbSessions += met(r, 0);
    else if (isInstagramSource(source)) row(ep).igSessions += met(r, 0);
  }
  for (const r of eventsRep.rows ?? []) {
    const source = dim(r, 0);
    if (!isFacebookSource(source) && !isInstagramSource(source)) continue;
    if (/bird.?logic/i.test(dim(r, 1))) continue;
    const ep = extractEpisode(dim(r, 2)) ?? (isBirdCampaign(dim(r, 1)) ? UNKNOWN_EPISODE : null);
    if (!ep) continue;
    const name = dim(r, 3);
    const x = row(ep);
    if (name === "calculate_price") x.calcSessions += met(r, 1);
    else if (name === "click_line") x.lineSessions += met(r, 1);
    else if (name === "submit_inquiry") x.inquirySessions += met(r, 1);
  }
  return [...map.values()].sort((a, b) =>
    a.episode === UNKNOWN_EPISODE ? 1 : b.episode === UNKNOWN_EPISODE ? -1 : a.episode.localeCompare(b.episode)
  );
}

// 列出期間內每一天；GA4 沒回傳的日子是「沒有資料」（null），不當成 0
export function fillTrend(
  rep: Ga4Report,
  start: string,
  end: string
): { rows: { date: string; users: number | null; views: number | null }[]; gaDays: number } {
  const got = new Map<string, { users: number; views: number }>();
  for (const r of rep.rows ?? []) got.set(dim(r, 0), { users: met(r, 0), views: met(r, 1) });
  const rows = listDates(start, end).map((d) => {
    const key = d.replace(/-/g, "");
    const v = got.get(key);
    return { date: key, users: v ? v.users : null, views: v ? v.views : null };
  });
  return { rows, gaDays: got.size };
}

// ============================================================
// 六、數據健康檢查（只在必要時提醒；真實零值不算異常）
// ============================================================
export interface HealthIssue {
  id: string;
  level: "error" | "warn" | "info";
  title: string;
  detail: string;
}

export interface HealthContext {
  apiStatus: ApiStatus;
  lastSuccessAt?: string | null;
  csvLastImport?: string | null; // 最近一次匯入的資料日期 yyyy-mm-dd；null = 從未匯入
  today?: string;
}

export function buildHealth(a: CutepointAnalytics | null, ctx: HealthContext): HealthIssue[] {
  const out: HealthIssue[] = [];
  const today = ctx.today ?? taipeiDate();
  if (ctx.apiStatus === "error") {
    out.push({ id: "ga_failed", level: "error", title: "GA4 更新失敗", detail: "目前沒有可用的快取資料，請稍後重新載入；持續失敗時檢查 Vercel 環境變數與服務帳號權限。" });
  } else if (ctx.apiStatus === "stale") {
    out.push({ id: "ga_stale", level: "warn", title: "GA4 更新失敗，顯示上次成功的資料", detail: `上次成功時間：${ctx.lastSuccessAt ? new Date(ctx.lastSuccessAt).toLocaleString("zh-TW", { hour12: false, timeZone: TZ }) : "未知"}` });
  }
  if (a) {
    if (a.timeZone && a.timeZone !== TZ) {
      out.push({ id: "tz", level: "warn", title: "GA4 資源時區不是台灣時間", detail: `GA4 回報時區為 ${a.timeZone}，日期會與台北日曆日有落差。請到 GA4 管理 → 資源設定改為 ${TZ}。` });
    }
    if (a.trendGaDays > a.period.days) {
      out.push({ id: "range", level: "error", title: "日期範圍錯誤", detail: `預期 ${a.period.days} 天，GA4 回傳 ${a.trendGaDays} 天。` });
    }
    const noGa = (a.trend ?? []).filter((t) => t.users === null).map((t) => t.date);
    const lastGa = (a.trend ?? []).filter((t) => t.users !== null).map((t) => t.date).pop() ?? "";
    const settled = shiftDate(today, -2).replace(/-/g, "");
    if (noGa.length && noGa.every((d) => d < lastGa && d < settled)) {
      // GA4 已過處理期、之後的日子也正常收到 → 追蹤沒有持續中斷，只是那天沒有紀錄
      out.push({ id: "ga_days_quiet", level: "info", title: `${noGa.map((d) => `${Number(d.slice(4, 6))}/${Number(d.slice(6))}`).join("、")} 沒有訪客紀錄`, detail: "GA4 已過處理期，之後的日期也正常收到資料，追蹤沒有持續中斷；最可能是當天正式網站沒有訪客（後台與測試網址不計）。不用處理。" });
    } else if (a.trendGaDays < a.period.days) {
      out.push({ id: "ga_days_missing", level: "warn", title: `有 ${a.period.days - a.trendGaDays} 天沒有收到 GA4 資料`, detail: `沒有資料的日期：${(a.trend ?? []).filter((t) => t.users === null).map((t) => `${Number(t.date.slice(4, 6))}/${Number(t.date.slice(6))}`).join("、") || "未取得"}。可能原因：GA4 尚在處理（最近 1～2 天）、當天沒有訪客、或追蹤中斷；無法只靠這點判定故障。影響：本期合計可能偏低。建議：兩天後重看，仍沒有再用 GA4 即時報表確認追蹤。` });
    }
    if (a.totals.calc.events === 0 && a.funnel.calcPageSessions > 0) {
      out.push({ id: "calc_missing", level: "warn", title: "沒有收到有效試算資料", detail: `有 ${a.funnel.calcPageSessions} 個工作階段進入試算頁，但沒有 calculate_price 事件，請確認追蹤是否正常。` });
    }
    const preview = a.hosts.filter((h) => h.host.toLowerCase() !== PROD_HOST);
    const previewSessions = preview.reduce((s, h) => s + h.sessions, 0);
    if (previewSessions > 0) {
      out.push({ id: "preview_host", level: "info", title: "已排除非正式網域流量", detail: `${preview.map((h) => `${h.host}（${h.sessions}）`).join("、")} 沒有計入經營指標，原始資料仍在 GA4。` });
    }
    const q = a.utmQuality;
    if (q.socialSessions > 0 && q.noCampaign / q.socialSessions >= 0.5) {
      out.push({ id: "utm_missing", level: "warn", title: "多數社群流量沒有 UTM", detail: `${q.noCampaign}／${q.socialSessions} 個社群導入工作階段沒有活動名稱，請改用「發文助手」複製文案與網址後發文。` });
    }
    if (q.inconsistent.length) {
      out.push({ id: "utm_inconsistent", level: "warn", title: "活動名稱寫法不一致", detail: q.inconsistent.map((g) => g.join(" / ")).join("；") });
    }
    const c = a.totals.calc;
    // 試算頁每換一組規格（防抖 0.8 秒、同規格不重送）就記一次，一位訪客調十來次屬正常；
    // 2026-12-16 門檻由 5 調為 20，避免正常使用也一直跳提醒。
    if (c.users >= 3 && c.events / c.users > 20) {
      out.push({ id: "calc_dup", level: "warn", title: "試算事件可能異常重複", detail: `平均每位試算者 ${(c.events / c.users).toFixed(1)} 次（每換一組規格記一次，超過 20 次才提醒），請用 GA4 DebugView 確認。` });
    }
    if (a.backendInquiries !== null && a.backendInquiries !== a.totals.inquiry.events) {
      out.push({ id: "inquiry_mismatch", level: "warn", title: "詢價事件與後端紀錄不一致", detail: `GA4 submit_inquiry ${a.totals.inquiry.events} 筆；後端詢價單 ${a.backendInquiries} 筆。可能原因：廣告攔截器、重複送出，或詢價單已刪除（稱呼含「測試」的測試單兩邊都不計）。` });
    }
  }
  if (ctx.csvLastImport === null) {
    out.push({ id: "csv_none", level: "info", title: "尚未匯入貼文 CSV", detail: "FB／IG 貼文成效需匯入週報 CSV 後才會顯示。" });
  } else if (ctx.csvLastImport && daysBetween(ctx.csvLastImport, today) > 14) {
    out.push({ id: "csv_old", level: "warn", title: "貼文資料超過 14 天未更新", detail: `最近一次資料日期：${ctx.csvLastImport}` });
  }
  return out;
}

// ============================================================
// 七、貼文 CSV（FB / IG）：自動辨識 → 驗證 → 合併
// ============================================================
export type Platform = "FB" | "IG";
export type FormatClass = "Reel" | "圖片" | "多圖" | "限時動態" | "其他";

export interface Post {
  key: string;
  platform: Platform;
  at: string; // yyyy-mm-dd hh:mm（台北）
  format: FormatClass;
  formatRaw: string;
  title?: string;
  url?: string;
  lengthSec?: number; // 影片長度（秒）
}

export interface Snapshot {
  postKey: string;
  date: string; // 取得數據的日期 yyyy-mm-dd
  views?: number;
  reach?: number;
  viewers?: number;
  engagement?: number;
  shares?: number;
  followers?: number;
  retention3s?: number; // 前段觀看留存（%）
  avgWatchSec?: number; // 平均觀看時間（秒）
  avgWatchPct?: number; // 平均觀看百分比（不等於完播率）
  completionRate?: number; // 完播率（%）
  likes?: number;
  comments?: number;
  saves?: number;
  newFollowers?: number;
  window?: SnapWindow; // CSV 明確標示的統計時點
}

export type SnapWindow = "24h" | "72h" | "7d";
export const SNAP_WINDOWS: { key: SnapWindow; label: string; days: number }[] = [
  { key: "24h", label: "24 小時", days: 1 },
  { key: "72h", label: "72 小時", days: 3 },
  { key: "7d", label: "7 天", days: 7 },
];

export const METRIC_KEYS = [
  "views", "reach", "viewers", "engagement", "shares", "followers",
  "retention3s", "avgWatchSec", "avgWatchPct", "completionRate", "likes", "comments", "saves", "newFollowers",
] as const;
export type MetricName = (typeof METRIC_KEYS)[number];

export type Variant = "A" | "B";
export const GENRES = ["職場", "諧音", "生活", "時事", "寵物", "無厘頭", "瘋狂發明", "其他"];
export const OPENINGS = ["誇張表情", "異常事件", "直接提問", "衝突開場", "一般開場", "其他"];
export const TEST_ITEMS = ["黃金前三秒", "誇張表情開場", "第一個笑點出現時間", "影片長度", "反轉結局", "配音與音效", "發文文案"];

export interface EpisodeRecord {
  episode: string; // EP11
  variant: Variant | "";
  title: string;
  publishDate: string;
  fbUrl: string;
  igUrl: string;
  character: string;
  genre: string;
  lengthSec: string;
  opening: string;
  firstLaughSec: string;
  testItem: string;
  productionTime: string;
  note: string;
  updatedAt: string;
}
export const recordKey = (r: Pick<EpisodeRecord, "episode" | "variant">) => `${r.episode}_${r.variant}`;

// utm_content 結尾 _a／_b，或文案中的「版本B」「B版」
export function extractVariant(text: string | null | undefined): Variant | null {
  if (!text) return null;
  const m = /_(?:reel|post|story)_([ab])(?![a-z0-9])/i.exec(text) ?? /版本\s*([AB])(?![A-Za-z])/i.exec(text) ?? /(?<![A-Za-z])([AB])\s*版/.exec(text);
  return m ? (m[1].toUpperCase() as Variant) : null;
}

export interface SocialStore {
  version: 2;
  posts: Record<string, Post>;
  snapshots: Record<string, Snapshot>; // key = postKey@date
  overrides: Record<string, string>; // 人工指定集數 postKey → EPxx
  imports: { at: string; file: string; dataDate: string; added: number; merged: number; invalid: number }[];
  episodes: Record<string, EpisodeRecord>;
  categories?: Record<string, string>; // 人工確認的分類 postKey → 分類（同步與匯入都不覆蓋）
}

export const emptyStore = (): SocialStore => ({ version: 2, posts: {}, snapshots: {}, overrides: {}, imports: [], episodes: {} });

// 舊版或不完整的資料補齊欄位
export function normalizeStore(input: unknown): SocialStore {
  const s = (input ?? {}) as Partial<SocialStore>;
  const obj = <T>(v: T | undefined): T => (v && typeof v === "object" ? v : ({} as T));
  return {
    version: 2,
    posts: obj(s.posts),
    snapshots: obj(s.snapshots),
    overrides: obj(s.overrides),
    imports: Array.isArray(s.imports) ? s.imports : [],
    episodes: obj(s.episodes),
    categories: obj(s.categories),
  };
}

// 同一快照：保留既有值，缺的欄位由另一份補上（不相加）
function fillSnapshot(base: Snapshot, extra: Snapshot): Snapshot {
  const out: Snapshot = { ...base };
  for (const k of METRIC_KEYS) if (out[k] === undefined && extra[k] !== undefined) out[k] = extra[k];
  if (!out.window && extra.window) out.window = extra.window;
  return out;
}

// 合併伺服器與某台裝置的資料；重複執行結果不變
export function mergeStores(server: SocialStore, client: SocialStore): SocialStore {
  const snapshots = { ...server.snapshots };
  for (const [k, v] of Object.entries(client.snapshots)) snapshots[k] = snapshots[k] ? fillSnapshot(snapshots[k], v) : v;
  const posts = { ...server.posts };
  for (const [k, v] of Object.entries(client.posts)) posts[k] = { ...v, ...posts[k] };
  const episodes = { ...server.episodes };
  for (const [k, v] of Object.entries(client.episodes)) if (!episodes[k] || v.updatedAt > episodes[k].updatedAt) episodes[k] = v;
  const imports = new Map([...server.imports, ...client.imports].map((i) => [`${i.at}|${i.file}`, i]));
  return {
    version: 2,
    posts,
    snapshots,
    overrides: { ...server.overrides, ...client.overrides },
    imports: [...imports.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-100),
    episodes,
    categories: { ...server.categories, ...client.categories },
  };
}

export interface ParsedRow {
  post: Post;
  snap: Snapshot;
}

export interface ParseResult {
  rows: ParsedRow[];
  errors: { line: number; reason: string }[];
  layout: string; // 偵測到的欄位格式，給畫面顯示
  dataDate: string;
  fatal?: string;
  headers?: string[]; // 原始標題列
  unknown?: string[]; // 未辨識、可人工對應的欄位
}

// 簡易 CSV 解析（支援雙引號、換行在引號內、逗號／Tab／分號分隔）
export function parseCsvText(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const firstLine = t.split(/\r?\n/, 1)[0] ?? "";
  const counts: [string, number][] = [",", "\t", ";"].map((d) => [d, firstLine.split(d).length - 1]);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const normHeader = (h: string) =>
  h
    .replace(/^﻿/, "")
    .toLowerCase()
    .replace(/[（(].*?[)）]/g, "")
    .replace(/[\s_]+/g, "");

const ALIASES: Record<string, string[]> = {
  time: ["發文時間", "發佈時間", "發布時間", "發文日期", "時間", "日期", "publishtime", "date"],
  platform: ["平台", "platform"],
  format: ["格式", "貼文類型", "類型", "type", "posttype"],
  views: ["瀏覽次數", "瀏覽量", "觀看次數", "觀看", "views"],
  reach: ["觸及人數", "觸及", "reach"],
  viewers: ["瀏覽者", "viewers"],
  combined: ["觸及人數/瀏覽者", "觸及人數／瀏覽者"],
  followers: ["追蹤者", "粉絲", "粉絲數", "followers"],
  engagement: ["互動", "互動數", "互動次數", "engagement"],
  shares: ["分享", "分享數", "shares"],
  title: ["標題", "貼文標題", "title", "內容"],
  url: ["貼文網址", "永久連結", "連結", "permalink", "url"],
  id: ["貼文id", "貼文編號", "postid", "id", "貼文代碼"],
  retention3s: ["前段觀看留存", "3秒留存率", "前3秒留存", "前三秒留存"],
  avgWatchSec: ["平均觀看時間", "平均觀看秒數", "averagewatchtime"],
  avgWatchPct: ["平均觀看百分比", "平均觀看比例"],
  completionRate: ["完播率", "completionrate"],
  likes: ["按讚數", "讚", "按讚", "心情數", "likes", "reactions"],
  comments: ["留言數", "留言", "comments"],
  saves: ["收藏數", "收藏", "儲存次數", "saves"],
  newFollowers: ["新增追蹤者", "追蹤人數增加", "新追蹤者", "follows"],
  length: ["影片長度", "長度", "時長", "duration"],
  window: ["統計時點", "統計時間點", "window"],
};

// 人工欄位對應時的選項
export const FIELD_LABEL: Record<string, string> = {
  time: "發文時間", platform: "平台", format: "格式", title: "標題", url: "貼文網址", id: "貼文編號",
  views: "瀏覽量", reach: "觸及人數", viewers: "瀏覽者", followers: "追蹤者總數", engagement: "互動", shares: "分享數",
  retention3s: "前段觀看留存", avgWatchSec: "平均觀看時間", avgWatchPct: "平均觀看百分比", completionRate: "完播率",
  likes: "按讚數", comments: "留言數", saves: "收藏數", newFollowers: "新增追蹤者", length: "影片長度", window: "統計時點",
};

// 秒數：「45」「45秒」「0:45」「1:02:03」
export function parseSeconds(v: string | undefined): number | undefined | "bad" {
  const s = (v ?? "").replace(/\s|秒|s$/gi, "");
  if (s === "" || s === "-" || s === "—") return undefined;
  const parts = s.split(":").map(Number);
  if (parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return "bad";
  return parts.reduce((a, n) => a * 60 + n, 0);
}

export function parseWindow(v: string): SnapWindow | undefined {
  const s = v.toLowerCase().replace(/\s/g, "");
  if (s === "24h" || s === "24小時" || s === "1天") return "24h";
  if (s === "72h" || s === "72小時" || s === "3天") return "72h";
  if (s === "7d" || s === "7天") return "7d";
  return undefined;
}

export function normFormat(raw: string): FormatClass {
  const s = raw.toLowerCase().replace(/\s+/g, "");
  if (!s) return "其他";
  if (s.includes("reel") || s.includes("短影音") || s.includes("影片") || s.includes("video")) return "Reel";
  if (s.includes("限時") || s.includes("story") || s.includes("stories")) return "限時動態";
  if (s.includes("輪播") || s.includes("多媒體") || s.includes("多圖") || s.includes("carousel") || s.includes("album")) return "多圖";
  if (s.includes("相片") || s.includes("圖片") || s.includes("照片") || s.includes("photo") || s.includes("image")) return "圖片";
  return "其他";
}

function parseNum(v: string | undefined): number | undefined | "bad" {
  const s = (v ?? "").replace(/[,，%\s]/g, "");
  if (s === "" || s === "-" || s === "—") return undefined; // 原始資料未提供
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : "bad";
}

// 支援 12/14 11:55、2026/12/14 11:55、2026-12-14 11:55、12/14/2026 11:55；沒有年份時取「不晚於資料日期」的最近一年
export function parsePostTime(raw: string, dataDate: string): { at: string; hour: number } | null {
  const s = raw.trim();
  let y: number | undefined;
  let mo: number;
  let d: number;
  let h: number;
  let mi: number;
  let m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})[ T]+(\d{1,2}):(\d{2})/.exec(s);
  if (m) {
    [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  } else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T]+(\d{1,2}):(\d{2})/.exec(s))) {
    [mo, d, y, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  } else if ((m = /^(\d{1,2})[/-](\d{1,2})[ T]+(\d{1,2}):(\d{2})/.exec(s))) {
    [mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  } else return null;
  if (h > 23 || mi > 59) return null;
  if (y === undefined) {
    y = Number(dataDate.slice(0, 4));
    const cand = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (cand > dataDate) y -= 1;
  }
  const ds = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (!isDateStr(ds)) return null;
  return { at: `${ds} ${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`, hour: h };
}

// 從檔名辨識平台與資料日期（例：FB_IG_貼文_20260922-20261214.csv → 資料日期 2026-12-14）
export function guessFromFileName(name: string): { platform: Platform | null; dataDate: string | null } {
  const n = name.toLowerCase();
  const fb = /(^|[^a-z])(fb|facebook)([^a-z]|$)/.test(n);
  const ig = /(^|[^a-z])(ig|instagram)([^a-z]|$)/.test(n);
  const dates = [...name.matchAll(/(20\d{2})(\d{2})(\d{2})/g)].map((x) => `${x[1]}-${x[2]}-${x[3]}`).filter(isDateStr);
  return {
    platform: fb && !ig ? "FB" : ig && !fb ? "IG" : null,
    dataDate: dates.length ? dates[dates.length - 1] : null,
  };
}

export function parseSocialCsv(
  text: string,
  // mapping：原始標題 → 欄位代號（人工對應）
  opts: { fileName?: string; today: string; dataDate?: string; mapping?: Record<string, string>; platform?: Platform }
): ParseResult {
  const guess = guessFromFileName(opts.fileName ?? "");
  const dataDate = opts.dataDate && isDateStr(opts.dataDate) ? opts.dataDate : guess.dataDate ?? opts.today;
  let headers: string[] = [];
  let unknown: string[] = [];
  const fail = (fatal: string): ParseResult => ({ rows: [], errors: [], layout: "", dataDate, fatal, headers, unknown });

  const table = parseCsvText(text);
  if (table.length < 2) return fail("CSV 沒有資料列（需含標題列與至少一筆貼文）");
  const header = table[0].map(normHeader);
  const col = (key: string) => {
    const names = ALIASES[key].map(normHeader);
    return header.findIndex((h) => names.includes(h));
  };
  const idx = Object.fromEntries(Object.keys(ALIASES).map((k) => [k, col(k)])) as Record<string, number>;
  headers = table[0].map((h) => h.replace(/^\uFEFF/, "").trim());
  for (const [name, key] of Object.entries(opts.mapping ?? {})) {
    const i = headers.indexOf(name);
    if (i >= 0 && key in ALIASES) idx[key] = i;
  }
  const used = new Set(Object.values(idx));
  unknown = headers.filter((h, i) => h && !used.has(i) && !/觸及率/.test(h));
  const defaultPlatform = opts.platform ?? guess.platform;
  // 「觸及人數(IG)/瀏覽者(FB)」會被 normHeader 去掉括號 → 「觸及人數/瀏覽者」
  if (idx.time < 0) return fail("找不到「發文時間」欄位，請確認標題列（編碼需為 UTF-8，Excel 另存請選「CSV UTF-8」）");
  if (idx.platform < 0 && !defaultPlatform) return fail("無法辨識平台：請加上「平台」欄（FB／IG），或在檔名加入 FB 或 IG");
  const RESULT_COLS = ["views", "reach", "viewers", "combined", "engagement", "shares", "retention3s", "avgWatchSec", "avgWatchPct", "completionRate", "likes", "comments", "saves", "newFollowers"];
  const metricCols = RESULT_COLS.filter((k) => idx[k] >= 0);
  if (!metricCols.length) return fail("找不到任何成效欄位（瀏覽次數、觸及人數、瀏覽者、互動…）");

  const layout = idx.combined >= 0 ? "觸及率格式（含追蹤者）" : idx.views >= 0 ? "貼文成效格式" : "自訂欄位";
  const rows: ParsedRow[] = [];
  const errors: { line: number; reason: string }[] = [];
  const seen = new Set<string>();

  for (let i = 1; i < table.length; i++) {
    const cells = table[i];
    const get = (k: string) => (idx[k] >= 0 ? (cells[idx[k]] ?? "").trim() : "");
    const line = i + 1;
    const pRaw = get("platform").toUpperCase();
    const platform: Platform | null =
      pRaw === "FB" || pRaw.includes("FACEBOOK") ? "FB" : pRaw === "IG" || pRaw.includes("INSTAGRAM") ? "IG" : idx.platform < 0 ? defaultPlatform : null;
    if (!platform) {
      errors.push({ line, reason: `平台「${get("platform")}」無法辨識（需 FB 或 IG）` });
      continue;
    }
    const time = parsePostTime(get("time"), dataDate);
    if (!time) {
      errors.push({ line, reason: `發文時間「${get("time")}」格式無法辨識` });
      continue;
    }
    const nums: Record<string, number | undefined> = {};
    let bad = "";
    for (const k of [...RESULT_COLS, "followers"]) {
      if (idx[k] < 0) continue;
      const v = k === "avgWatchSec" ? parseSeconds(cells[idx[k]]) : parseNum(cells[idx[k]]);
      if (v === "bad") bad = k;
      else nums[k] = v;
    }
    if (bad) {
      errors.push({ line, reason: `數字欄位格式錯誤（${bad}）` });
      continue;
    }
    // 合併欄：IG = 觸及人數，FB = 瀏覽者
    let reach = nums.reach;
    let viewers = nums.viewers;
    if (nums.combined !== undefined) {
      if (platform === "IG") reach = reach ?? nums.combined;
      else viewers = viewers ?? nums.combined;
    }
    if (reach === undefined && viewers === undefined && RESULT_COLS.every((k) => nums[k] === undefined)) {
      errors.push({ line, reason: "沒有任何成效數字" });
      continue;
    }
    const formatRaw = get("format");
    // 沒有格式欄、檔名寫明 Reels → 視為 Reel
    const format = idx.format < 0 && /reels?/i.test(opts.fileName ?? "") ? "Reel" : normFormat(formatRaw);
    const id = get("id");
    const key = id ? `${platform}|id:${id}` : `${platform}|${time.at}|${format}`;
    if (seen.has(key)) {
      errors.push({ line, reason: "與檔案內另一列重複（已略過）" });
      continue;
    }
    seen.add(key);
    const title = get("title");
    const url = get("url");
    const len = parseSeconds(get("length"));
    const snapWindow = parseWindow(get("window"));
    const extra: Partial<Snapshot> = {};
    for (const k of ["retention3s", "avgWatchSec", "avgWatchPct", "completionRate", "likes", "comments", "saves", "newFollowers"] as const) {
      if (nums[k] !== undefined) extra[k] = nums[k];
    }
    rows.push({
      post: { key, platform, at: time.at, format, formatRaw, ...(title ? { title } : {}), ...(url ? { url } : {}), ...(typeof len === "number" ? { lengthSec: len } : {}) },
      snap: {
        postKey: key,
        date: dataDate,
        views: nums.views,
        reach,
        viewers,
        engagement: nums.engagement,
        shares: nums.shares,
        followers: nums.followers,
        ...extra,
        ...(snapWindow ? { window: snapWindow } : {}),
      },
    });
  }
  return { rows, errors, layout, dataDate, headers, unknown };
}

const minutesApart = (a: string, b: string) => Math.abs(Date.parse(a.replace(" ", "T") + "Z") - Date.parse(b.replace(" ", "T") + "Z")) / 60000;

// 合併匯入：同一貼文同一天只保留一份快照（缺的欄位補上，不重複計算）；不同日期保留為新快照
export function mergeImport(
  store: SocialStore,
  parsed: ParseResult,
  file: string,
  nowIso: string
): { store: SocialStore; added: number; merged: number } {
  const next: SocialStore = {
    ...store,
    posts: { ...store.posts },
    snapshots: { ...store.snapshots },
  };
  let added = 0;
  let merged = 0;
  // 先認出「匯入前就存在」的同一則貼文；同一份檔案內的兩列永遠視為不同貼文
  const match = new Map<ParsedRow, string>();
  const claimed = new Set(parsed.rows.map((r) => r.post.key).filter((k) => store.posts[k]));
  for (const tolerance of [0, 1]) {
    for (const row of parsed.rows) {
      const post = row.post;
      if (store.posts[post.key] || match.has(row)) continue;
      // 不同匯出檔的時間可能差 1 分鐘，或沒有格式欄（其他）
      const same = Object.values(store.posts).find(
        (p) =>
          !claimed.has(p.key) &&
          p.platform === post.platform &&
          ((!!post.url && p.url === post.url) ||
            (minutesApart(p.at, post.at) <= tolerance && (p.format === post.format || p.format === "其他" || post.format === "其他")))
      );
      if (same) {
        match.set(row, same.key);
        claimed.add(same.key);
      }
    }
  }
  for (const row of parsed.rows) {
    let { post, snap } = row;
    const key = match.get(row);
    if (key) {
      post = { ...post, key };
      snap = { ...snap, postKey: key };
    }
    const old0 = next.posts[post.key];
    // 已知的格式不被「其他」蓋掉，時間以先匯入的為準
    next.posts[post.key] = old0 ? { ...old0, ...post, at: old0.at, ...(post.format === "其他" ? { format: old0.format, formatRaw: old0.formatRaw } : {}) } : post;
    const sk = `${snap.postKey}@${snap.date}`;
    const old = next.snapshots[sk];
    if (!old) {
      next.snapshots[sk] = snap;
      added++;
    } else {
      next.snapshots[sk] = fillSnapshot(old, snap);
      merged++;
    }
  }
  next.imports = [
    ...store.imports,
    { at: nowIso, file, dataDate: parsed.dataDate, added, merged, invalid: parsed.errors.length },
  ].slice(-30);
  return { store: next, added, merged };
}

export type MetricValues = Partial<Record<MetricName, number>>;

export interface LatestPost extends Post, MetricValues {
  category?: string; // 人工確認的分類
  date: string; // 最新快照日期
  episode: string | null;
  variant: Variant | null;
  snapshotCount: number;
  snaps: Snapshot[]; // 依日期排序
}

// 每則貼文每個指標取「最近一次有提供的值」（累積值，不跨日期相加）
export function latestPosts(store: SocialStore): LatestPost[] {
  const byPost = new Map<string, Snapshot[]>();
  for (const s of Object.values(store.snapshots)) byPost.set(s.postKey, [...(byPost.get(s.postKey) ?? []), s]);
  const records = Object.values(store.episodes ?? {});
  const out: LatestPost[] = [];
  for (const [k, snaps] of byPost) {
    const p = store.posts[k];
    if (!p) continue;
    snaps.sort((a, b) => a.date.localeCompare(b.date));
    const values: MetricValues = {};
    for (const s of snaps) for (const m of METRIC_KEYS) if (s[m] !== undefined) values[m] = s[m];
    // 集數紀錄裡填了同一個影片網址 → 直接認定集數與版本
    const rec = p.url ? records.find((r) => sameUrl(p.url!, p.platform === "FB" ? r.fbUrl : r.igUrl)) : undefined;
    out.push({
      ...p,
      ...values,
      date: snaps[snaps.length - 1].date,
      category: store.categories?.[k] || undefined,
      episode: store.overrides[k] || (rec?.episode ?? extractEpisode(p.title, p.url)),
      variant: (rec?.variant || extractVariant(p.title)) ?? null,
      snapshotCount: snaps.length,
      snaps,
    });
  }
  // 追蹤者：單則貼文快照沒填時，用同平台最新的追蹤者數
  const f = followersByPlatform(store);
  for (const p of out) if (p.followers === undefined) p.followers = f[p.platform].latest ?? undefined;
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

const sameUrl = (a: string, b: string) => {
  const n = (u: string) => u.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  return !!b.trim() && n(a) === n(b);
};

// 指定統計時點的快照：CSV 有標示就用標示，否則只接受「資料日期剛好是發文後第 1／3／7 天」；沒有就不補算
export function windowSnapshot(p: LatestPost, w: SnapWindow): Snapshot | null {
  const days = SNAP_WINDOWS.find((x) => x.key === w)!.days;
  return (
    p.snaps.find((s) => s.window === w) ??
    p.snaps.find((s) => !s.window && daysBetween(p.at.slice(0, 10), s.date) - 1 === days) ??
    null
  );
}

export function perThousandReach(newFollowers: number | undefined, reach: number | undefined): number | null {
  return newFollowers !== undefined && reach ? Math.round((newFollowers / reach) * 10000) / 10 : null;
}

export interface ReviewResult {
  best: string[];
  weak: string[];
  dropoff: string[];
  keep: string[];
  nextTest: string;
}

const postName = (p: LatestPost) => `${p.platform} ${p.episode ?? p.at.slice(5, 10)}${p.variant ? ` ${p.variant}版` : ""}`;

// 短影音週檢討：同平台內比較；樣本不足就直說
export function reviewReels(all: LatestPost[], records: EpisodeRecord[], today: string = taipeiDate()): ReviewResult {
  const reels = all.filter((p) => p.format === "Reel");
  const recent = reels.filter((p) => p.at.slice(0, 10) >= shiftDate(today, -13));
  const best: string[] = [];
  const weak: string[] = [];
  const dropoff: string[] = [];
  for (const [pf, cat] of (["FB", "IG"] as Platform[]).flatMap((x) => CATEGORIES.map((c) => [x, c] as const))) {
    const g = recent.filter((p) => p.platform === pf && categoryOf(p.title, p.episode, p.category) === cat && primaryRatio(p) !== null).sort((a, b) => primaryRatio(b)! - primaryRatio(a)!);
    if (!g.length) continue;
    if (g.length < 3) {
      best.push(`${pf}・${cat}：近 14 天可比較的短影音只有 ${g.length} 支，樣本不足。`);
      continue;
    }
    const top = g[0];
    const low = g[g.length - 1];
    best.push(`${pf}・${cat}：${postName(top)}（${primaryCount(top)} ${pf === "IG" ? "觸及" : "瀏覽者"}）`);
    weak.push(`${pf}・${cat}：${postName(low)}（${primaryCount(low)} ${pf === "IG" ? "觸及" : "瀏覽者"}）`);
    if (low.retention3s !== undefined && low.retention3s < 50) dropoff.push(`${postName(low)}：前段觀看留存 ${low.retention3s}%，開場可能沒抓住觀眾。`);
    if (low.avgWatchPct !== undefined && low.avgWatchPct < 50) dropoff.push(`${postName(low)}：平均只看 ${low.avgWatchPct}%，中段節奏或長度值得檢查。`);
  }
  if (!best.length) best.push("近 14 天沒有可比較的短影音，樣本不足。");
  if (!dropoff.length) dropoff.push("沒有足夠的留存／觀看百分比資料，無法判斷流失原因。");

  const keep: string[] = [];
  for (const [label, pick] of [["角色", (r: EpisodeRecord) => r.character], ["劇情類型", (r: EpisodeRecord) => r.genre]] as const) {
    const groups = new Map<string, number[]>();
    for (const r of records) {
      const name = pick(r).trim();
      if (!name) continue;
      for (const p of reels) {
        // 只用 IG（觸及）比較，避免混用兩個平台的定義
        if (p.platform !== "IG" || p.episode !== r.episode || (r.variant && p.variant !== r.variant)) continue;
        const v = primaryRatio(p);
        if (v !== null) groups.set(name, [...(groups.get(name) ?? []), v]);
      }
    }
    const ok = [...groups].filter(([, v]) => v.length >= 3).sort((a, b) => median(b[1])! - median(a[1])!);
    keep.push(ok.length ? `${label}：${ok[0][0]}（IG 中位數 ${Math.round(median(ok[0][1])!)}%，${ok[0][1].length} 支）` : `${label}：各組不到 3 支，樣本不足。`);
  }
  const tested = new Set(records.map((r) => r.testItem).filter(Boolean));
  const next = TEST_ITEMS.find((t) => !tested.has(t));
  return { best, weak: weak.length ? weak : ["樣本不足"], dropoff, keep, nextTest: next ? `${next}：做 A、B 兩版，其他條件盡量相同。` : "七個項目都測過了，請重測樣本最少的項目。" };
}

export function followersByPlatform(store: SocialStore): Record<Platform, { latest: number | null; latestDate: string | null; net: number | null }> {
  const res = {} as Record<Platform, { latest: number | null; latestDate: string | null; net: number | null }>;
  for (const pf of ["FB", "IG"] as Platform[]) {
    const byDate = new Map<string, number>();
    for (const s of Object.values(store.snapshots)) {
      if (s.followers === undefined || store.posts[s.postKey]?.platform !== pf) continue;
      byDate.set(s.date, s.followers);
    }
    const dates = [...byDate.keys()].sort();
    const first = dates[0];
    const last = dates[dates.length - 1];
    res[pf] = {
      latest: last ? byDate.get(last)! : null,
      latestDate: last ?? null,
      // 淨增粉數需至少兩個不同日期的追蹤者快照，否則「未提供」
      net: dates.length >= 2 ? byDate.get(last)! - byDate.get(first)! : null,
    };
  }
  return res;
}

// ---------- 影片分類（由文案自動判斷，不需手動輸入） ----------
export const CATEGORIES = ["鳥事四起", "鳥有歪理", "3D商品影片", "未分類"] as const;
export type Category = (typeof CATEGORIES)[number];
export function categoryOf(title?: string, episode?: string | null, manual?: string): Category {
  // 2026-12-28 更名：舊資料的「鳥生涼言」一律視為「鳥有歪理」（不改寫已存資料）
  const m = manual === "鳥生涼言" ? "鳥有歪理" : manual;
  if (m && (CATEGORIES as readonly string[]).includes(m)) return m as Category;
  const t = title ?? "";
  if (/鳥有歪理|鳥生涼言/.test(t)) return "鳥有歪理";
  if (episode || extractEpisode(t) || /鳥事四起|鳥家族|鸚鵡日常|feathered ?chaos/i.test(t)) return "鳥事四起";
  if (/3D|公仔|列印|浮雕|客製/i.test(t)) return "3D商品影片";
  return "未分類";
}

// ---------- 資料完整性：每個指標有幾支拿得到（缺值不當 0） ----------
export interface CoverageRow {
  retention3s?: number | null;
  completionRate?: number | null;
  shares?: number | null;
  views?: number | null;
  newFollowers?: number | null;
}
export function coverage(rows: CoverageRow[]): { label: string; have: number }[] {
  const has = (v: number | null | undefined) => v !== null && v !== undefined;
  return [
    { label: "前3秒留存", have: rows.filter((r) => has(r.retention3s)).length },
    { label: "完播率", have: rows.filter((r) => has(r.completionRate)).length },
    { label: "分享率", have: rows.filter((r) => has(r.shares) && (r.views ?? 0) > 0).length },
    { label: "增粉", have: rows.filter((r) => has(r.newFollowers)).length },
  ];
}

// 主指標比例：IG = 觸及人數 ÷ 追蹤者；FB = 瀏覽者 ÷ 追蹤者（兩者定義不同，不直接比較）
export function primaryCount(p: LatestPost): number | undefined {
  return p.platform === "IG" ? p.reach : p.viewers;
}
export function primaryRatio(p: LatestPost): number | null {
  const c = primaryCount(p);
  return c !== undefined && p.followers && p.followers > 0 ? (c / p.followers) * 100 : null;
}
export function viewRatio(p: LatestPost): number | null {
  return p.views !== undefined && p.followers && p.followers > 0 ? (p.views / p.followers) * 100 : null;
}

export const MATURE_DAYS = 7; // 發布滿幾天才納入「發文時間」比較（避免新貼文數字還在成長）
export function isMature(p: LatestPost): boolean {
  return daysBetween(p.at.slice(0, 10), p.date) - 1 >= MATURE_DAYS;
}

export interface GroupStat {
  n: number;
  median: number | null; // 主指標比例（%）
  enough: boolean; // 樣本是否足夠下結論（≥3 則）
}
export function groupStat(posts: LatestPost[]): GroupStat {
  const v = posts.map(primaryRatio).filter((x): x is number => x !== null);
  return { n: v.length, median: median(v), enough: v.length >= 3 };
}

export function weekdayOf(at: string): number {
  const [y, m, d] = at.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export const WEEKDAY_LABEL = ["日", "一", "二", "三", "四", "五", "六"];

// ============================================================
// 八、洞察與週報（規則 + 模板，不依賴付費 AI）
// ============================================================
export interface InsightInput {
  a: CutepointAnalytics;
  reel?: GroupStat;
  image?: GroupStat;
}
export interface Insights {
  good: string[];
  improve: string[];
  actions: string[]; // 固定三項
}

const fmtChange = (c: number | null) => (c === null ? "" : `（${c > 0 ? "+" : ""}${c}%）`);

export function buildInsights(input: InsightInput): Insights {
  const { a, reel, image } = input;
  const t = a.totals;
  const p = a.prev;
  const good: string[] = [];
  const improve: string[] = [];
  const actions: string[] = [];

  if (t.sessions === 0) {
    return {
      good: [],
      improve: ["此期間 GA4 沒有任何工作階段，無法產生建議。"],
      actions: ["確認 GA4 追蹤碼與資料串流正常", "確認日期範圍", "稍後重新載入"],
    };
  }
  const uc = pctChange(t.users, p.users);
  if (p.users >= 5 && uc !== null) {
    if (uc >= 20) good.push(`網站使用者較上期成長${fmtChange(uc)}。`);
    else if (uc <= -20) improve.push(`網站使用者較上期下降${fmtChange(uc)}。`);
  } else if (p.users < 5) {
    improve.push("上期樣本少於 5 位使用者，增減幅度僅供參考。");
  }
  if (t.calc.users > 0 && t.calc.users >= p.calc.users && p.calc.users > 0) good.push(`不重複試算人數 ${t.calc.users} 人，不低於上期。`);
  if ((a.backendInquiries ?? 0) > 0) good.push(`本期有 ${a.backendInquiries} 筆正式詢價單。`);
  const fbIg = a.facebook.sessions + a.instagram.sessions;
  if (fbIg > 0 && a.facebook.inquirySessions + a.instagram.inquirySessions > 0) good.push("FB／IG 導入的流量已出現詢價。");

  if (t.calc.users > 0 && t.line.sessions + t.inquiry.sessions === 0) {
    improve.push(`有 ${t.calc.users} 位使用者試算，但沒有人點 LINE 或送詢價。`);
    actions.push("試算結果旁強化「加 LINE 問 Q醬」按鈕與免費小修說明，並用手機實機走一次流程");
  }
  if (a.utmQuality.socialSessions > 0 && a.utmQuality.noCampaign / a.utmQuality.socialSessions >= 0.5) {
    improve.push("多數社群流量沒有 UTM，無法判斷是哪一則貼文帶來。");
    actions.push("本週所有 FB／IG 貼文與限時動態一律用「一鍵 UTM 網址」");
  }
  if (a.facebook.sessions + a.instagram.sessions === 0) {
    improve.push("本期沒有 FB／IG 導入網站的流量。");
    actions.push("Reel 結尾與留言置頂放上網站連結（IG 放限時動態連結貼紙）");
  }
  if (reel && image && reel.enough && image.enough && reel.median !== null && image.median !== null) {
    if (reel.median > image.median * 1.5) good.push(`Reel 的中位數比例（${Math.round(reel.median)}%）明顯高於圖片（${Math.round(image.median)}%）。`);
    else if (image.median > reel.median * 1.5) improve.push(`圖片貼文的中位數比例高於 Reel（樣本 Reel ${reel.n}／圖片 ${image.n} 則）。`);
  } else if (reel || image) {
    improve.push("Reel／圖片樣本不足 3 則，暫不做格式優劣判斷。");
  }
  const dropPage = a.funnel.calcPageSessions > 0 && a.funnel.calcSessions / a.funnel.calcPageSessions < 0.5;
  if (dropPage) {
    improve.push(`進入試算頁的 ${a.funnel.calcPageSessions} 個工作階段中，只有 ${a.funnel.calcSessions} 個完成試算。`);
    actions.push("檢查試算頁手機版首屏：預設規格、按鈕位置與載入速度");
  }

  // 初期內容策略（測試用，依實際數據調整）
  const defaults = [
    "初期內容配置（測試用）：鳥事四起 40%／鳥有歪理 20%／3D商品與作品案例 30%／試算及詢價導流 10%",
    "FB 測試 09:00、11:00、15:00，IG 測試 09:00、16:00、17:00，並加排 1～2 則 19:00～21:00",
    "每則貼文發布滿 7 天後再匯入 CSV，累積樣本後再判斷最佳時段",
  ];
  for (const d of defaults) if (actions.length < 3) actions.push(d);
  return { good: good.slice(0, 3), improve: improve.slice(0, 3), actions: actions.slice(0, 3) };
}

export function buildWeeklyReport(input: InsightInput & { health: HealthIssue[]; topPosts?: LatestPost[] }): string {
  const { a, health, topPosts } = input;
  const ins = buildInsights(input);
  const t = a.totals;
  const p = a.prev;
  const row = (label: string, cur: number, prev: number) => `| ${label} | ${cur} | ${prev} | ${pctChange(cur, prev) === null ? "—" : `${pctChange(cur, prev)}%`} |`;
  const social = (name: string, s: SocialAnalytics) =>
    `| ${name} | ${s.sessions} | ${s.calcSessions} | ${s.lineSessions} | ${s.inquirySessions} | ${s.conversionRate === null ? "—" : `${s.conversionRate}%`} |`;
  const lines: string[] = [];
  lines.push(`# 萌點網站週報｜${fmtRange(a.period.start, a.period.end)}`);
  lines.push("");
  lines.push(`> 統計期間：${fmtRange(a.period.start, a.period.end)}（台北時間）；比較期間：${fmtRange(a.period.prevStart, a.period.prevEnd)}。${a.period.provisional ? "含今天，數據為暫定。" : "最近 1～2 天的數據 GA4 可能仍在處理，後續更新時會回補。"}`);
  lines.push("");
  lines.push("## 1. 本週與上週流量比較");
  lines.push("| 指標 | 本期 | 上期 | 變化 |", "|---|---|---|---|");
  lines.push(row("網站使用者", t.users, p.users), row("網站瀏覽量", t.pageViews, p.pageViews), row("工作階段", t.sessions, p.sessions));
  lines.push(row("不重複試算人數", t.calc.users, p.calc.users), row("LINE 點擊（事件）", t.line.events, p.line.events), row("GA4 詢價事件", t.inquiry.events, p.inquiry.events));
  const inq = a.backendInquiries;
  const prevInq = a.prevBackendInquiries ?? null;
  lines.push(inq !== null && prevInq !== null ? row("正式詢價單（後端）", inq, prevInq) : `| 正式詢價單（後端） | ${inq ?? "未取得"} | ${prevInq ?? "未取得"} | — |`);
  lines.push("");
  lines.push("## 2. FB、IG 導流（GA4，工作階段口徑）");
  lines.push("| 平台 | 導入工作階段 | 有試算 | 點 LINE | 有詢價 | 詢價轉換率 |", "|---|---|---|---|---|---|");
  lines.push(social("Facebook", a.facebook), social("Instagram", a.instagram));
  lines.push("");
  lines.push("## 3. 最佳貼文與短影音");
  if (topPosts && topPosts.length) {
    for (const x of topPosts.slice(0, 3)) {
      lines.push(`- ${x.at} ${x.platform} ${x.format}${x.episode ? `（${x.episode}）` : ""}：${primaryCount(x) ?? "未提供"} ${x.platform === "IG" ? "觸及人數" : "瀏覽者"}`);
    }
  } else lines.push("- 本期沒有可比較的貼文資料（請先匯入貼文 CSV）。");
  if (a.episodes.length) lines.push(`- 《鳥事四起》集數導流：${a.episodes.map((e) => `${e.episode} 導入 ${e.fbSessions + e.igSessions}`).join("、")}`);
  lines.push("");
  lines.push("## 4. 發文時間建議");
  lines.push("- 樣本不足前不下絕對判斷；請看後台「最佳發文時間」的樣本數與中位數。目前測試時段：FB 09:00／11:00／15:00，IG 09:00／16:00／17:00，另測 19:00～21:00。");
  lines.push("");
  lines.push("## 5. 價格試算與詢價表現");
  lines.push(`- 試算：${t.calc.events} 次／${t.calc.users} 人（${t.calc.sessions} 個工作階段）`);
  lines.push(`- LINE 點擊：${t.line.events} 次／${t.line.sessions} 個工作階段（點擊不等於實際詢問）`);
  lines.push(`- 正式詢價單（後端）：${a.backendInquiries === null ? "未取得" : `${a.backendInquiries} 筆`}`);
  lines.push(`- GA4 詢價事件：${t.inquiry.events} 次`);
  lines.push("");
  lines.push("## 6. 數據異常或缺漏");
  if (health.length) for (const h of health) lines.push(`- [${h.level === "error" ? "錯誤" : h.level === "warn" ? "注意" : "提示"}] ${h.title}：${h.detail}`);
  else lines.push("- 無");
  lines.push("");
  lines.push("## 7. 下週三項改善行動");
  ins.actions.forEach((x, i) => lines.push(`${i + 1}. ${x}`));
  return lines.join("\n");
}
