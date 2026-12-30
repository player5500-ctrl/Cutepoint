// GA4 Data API（server 端專用）— 萌點 / Cutepoint
// 注意：本檔案只能在 API Route / Server 端使用，絕不可被前端元件 import。
// 使用環境變數（皆不可加 NEXT_PUBLIC_ 前綴）：
//   GA4_PROPERTY_ID_CUTEPOINT      GA4 Property ID（純數字）
//   GOOGLE_ANALYTICS_CLIENT_EMAIL  service account email
//   GOOGLE_ANALYTICS_PRIVATE_KEY   service account private key（\n 會自動還原）
// 不引入任何第三方套件：以 Node 內建 crypto 簽 JWT，直接呼叫 GA4 Data API REST。
// 統計邏輯（來源分類、UTM、集數、轉換率…）都在 socialAnalytics.ts，這裡只負責「查詢與組裝」。

import crypto from "crypto";
import {
  KEY_EVENTS,
  PROD_HOST,
  buildChannels,
  buildEpisodes,
  buildSocial,
  buildTotals,
  buildUtmQuality,
  fillTrend,
  parseEventStats,
  isInstagramSource,
  isFacebookSource,
  taipeiDate,
  type CutepointAnalytics,
  type Ga4Report,
  type Period,
} from "./socialAnalytics";

// 舊程式與測試沿用的名稱
export {
  isFacebookSource,
  isInstagramSource,
  classifyFbMedium,
  rate,
  buildSocial as buildFacebook,
} from "./socialAnalytics";
export { resolvePeriod, type RangeKey } from "./socialAnalytics";

// ====== 環境變數 ======
function getEnv() {
  const propertyId = process.env.GA4_PROPERTY_ID_CUTEPOINT ?? "";
  const clientEmail = process.env.GOOGLE_ANALYTICS_CLIENT_EMAIL ?? "";
  // Vercel 環境變數常把換行存成字面 \n，這裡還原成真正的換行
  const privateKey = (process.env.GOOGLE_ANALYTICS_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");
  return { propertyId, clientEmail, privateKey };
}

// 同一個 GA4 資源底下可能有多個網站／預覽網址：經營指標只取正式網域。
// GA4_HOSTNAME_FILTER_CUTEPOINT 只在填「完整網域」時覆寫（舊的 "cutepoint" 這類片段會被忽略）。
function prodHost(): string {
  const v = process.env.GA4_HOSTNAME_FILTER_CUTEPOINT ?? "";
  return v.includes(".") ? v : PROD_HOST;
}

interface Ga4Filter {
  filter?: {
    fieldName: string;
    stringFilter?: { matchType: string; value: string; caseSensitive?: boolean };
    inListFilter?: { values: string[]; caseSensitive?: boolean };
  };
  andGroup?: { expressions: Ga4Filter[] };
  orGroup?: { expressions: Ga4Filter[] };
  notExpression?: Ga4Filter;
}

const hostIsProd = (): Ga4Filter => ({
  filter: { fieldName: "hostName", stringFilter: { matchType: "EXACT", value: prodHost(), caseSensitive: false } },
});
// 後台頁面（/admin 及子頁）
const adminPage: Ga4Filter = {
  filter: { fieldName: "pagePath", stringFilter: { matchType: "BEGINS_WITH", value: "/admin", caseSensitive: false } },
};

// 公開網站：正式網域且不是 /admin。只在查詢時排除，GA4 原始資料不動。
function withHostFilter(extra?: Ga4Filter): Ga4Filter {
  return { andGroup: { expressions: [hostIsProd(), { notExpression: adminPage }, ...(extra ? [extra] : [])] } };
}

const eventIn = (values: string[]): Ga4Filter => ({
  filter: { fieldName: "eventName", inListFilter: { values, caseSensitive: true } },
});

// 已送進 GA4 的測試單事件無法刪除，只能查詢時排除。僅列「當天後端確認沒有真實詢價」的日期。
// 2026-12-29：手機測試單 CP-79887。之後的測試單在前台就不送事件，不必再加日期。
const TEST_INQUIRY_DATES = ["20261229"];
const notTestInquiry: Ga4Filter = {
  notExpression: {
    andGroup: { expressions: [eventIn(["submit_inquiry"]), { filter: { fieldName: "date", inListFilter: { values: TEST_INQUIRY_DATES } } }] },
  },
};
const withEvents = (values: string[]): Ga4Filter => withHostFilter({ andGroup: { expressions: [eventIn(values), notTestInquiry] } });

// 是否已設定 GA4 環境變數（未設定時 API 回報「尚未設定」，不報錯）
export function gaConfigured(): boolean {
  const { propertyId, clientEmail, privateKey } = getEnv();
  return !!(propertyId && clientEmail && privateKey);
}

// 缺少哪些環境變數（僅回傳變數名稱，絕不回傳內容）
export function missingGaEnv(): string[] {
  const { propertyId, clientEmail, privateKey } = getEnv();
  const missing: string[] = [];
  if (!propertyId) missing.push("GA4_PROPERTY_ID_CUTEPOINT");
  if (!clientEmail) missing.push("GOOGLE_ANALYTICS_CLIENT_EMAIL");
  if (!privateKey) missing.push("GOOGLE_ANALYTICS_PRIVATE_KEY");
  return missing;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// 以 service account 簽 JWT 換取 access token
async function getAccessToken(): Promise<string> {
  const { clientEmail, privateKey } = getEnv();
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      iss: clientEmail,
      scope: "https://www.googleapis.com/auth/analytics.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  const jwt = `${unsigned}.${base64url(signer.sign(privateKey))}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    // 只回報 HTTP 狀態，不輸出憑證內容
    throw new Error(`OAuth token exchange failed: ${res.status}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("OAuth response missing access_token");
  return json.access_token;
}

interface Ga4ReportMeta extends Ga4Report {
  metadata?: { timeZone?: string };
}

async function runReport(token: string, body: object): Promise<Ga4ReportMeta> {
  const { propertyId } = getEnv();
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`GA4 runReport failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  return (await res.json()) as Ga4ReportMeta;
}

// ====== 主查詢 ======
// 日期一律以「台北日曆日」明確指定（yyyy-mm-dd），不使用 7daysAgo 這類相對寫法，
// 避免「近 7 天」實際抓到 8 天，也讓畫面可以直接顯示實際統計日期。
export async function fetchCutepointAnalytics(
  period: Period,
  backendInquiries: number | null = null
): Promise<CutepointAnalytics> {
  const token = await getAccessToken();
  const dateRanges = [{ startDate: period.start, endDate: period.end }];
  const prevRanges = [{ startDate: period.prevStart, endDate: period.prevEnd }];
  const today = taipeiDate();
  const run = (body: object) => runReport(token, body);
  const eventNames = [...KEY_EVENTS, "click_facebook"];

  // GA4 Data API 同一資源同時最多 10 個請求，分兩批送
  const [todayRep, totalsRep, prevTotalsRep, evRep, prevEvRep, trendRep, pagesRep, sessionsRep] = await Promise.all([
    run({ dateRanges: [{ startDate: today, endDate: today }], metrics: [{ name: "activeUsers" }], dimensionFilter: withHostFilter() }),
    run({
      dateRanges,
      metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "sessions" }],
      dimensionFilter: withHostFilter(),
    }),
    run({
      dateRanges: prevRanges,
      metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "sessions" }],
      dimensionFilter: withHostFilter(),
    }),
    // 關鍵事件：次數、不重複使用者、有此事件的工作階段
    run({
      dateRanges,
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "eventCount" }, { name: "activeUsers" }, { name: "sessions" }],
      dimensionFilter: withEvents(eventNames),
      limit: 20,
    }),
    run({
      dateRanges: prevRanges,
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "eventCount" }, { name: "activeUsers" }, { name: "sessions" }],
      dimensionFilter: withEvents(eventNames),
      limit: 20,
    }),
    run({
      dateRanges,
      dimensions: [{ name: "date" }],
      metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }],
      dimensionFilter: withHostFilter(),
      orderBys: [{ dimension: { dimensionName: "date" } }],
      limit: 400,
    }),
    run({
      dateRanges,
      dimensions: [{ name: "pagePath" }],
      metrics: [{ name: "screenPageViews" }],
      dimensionFilter: withHostFilter(),
      orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
      limit: 5,
    }),
    // 工作階段 × 來源 / 媒介 / 活動 / 貼文（來源分類、UTM 品質、FB／IG 共用）
    run({
      dateRanges,
      dimensions: [
        { name: "sessionSource" },
        { name: "sessionMedium" },
        { name: "sessionCampaignName" },
        { name: "sessionManualAdContent" },
      ],
      metrics: [{ name: "sessions" }],
      dimensionFilter: withHostFilter(),
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 1000,
    }),
  ]);

  const [socialEventsRep, fbTrendSessionsRep, fbTrendEventsRep, eventsRankRep, productRep, ctaRep, hostsRep, adminRep] =
    await Promise.all([
      // 社群導入後的關鍵事件（依活動 / 貼文拆分）；sessions = 有此事件的工作階段
      run({
        dateRanges,
        dimensions: [
          { name: "sessionSource" },
          { name: "sessionCampaignName" },
          { name: "sessionManualAdContent" },
          { name: "eventName" },
        ],
        metrics: [{ name: "eventCount" }, { name: "sessions" }],
        dimensionFilter: withEvents(["submit_inquiry", "click_line", "calculate_price"]),
        limit: 2000,
      }),
      run({
        dateRanges,
        dimensions: [{ name: "date" }, { name: "sessionSource" }, { name: "sessionMedium" }],
        metrics: [{ name: "sessions" }],
        dimensionFilter: withHostFilter(),
        orderBys: [{ dimension: { dimensionName: "date" } }],
        limit: 5000,
      }),
      run({
        dateRanges,
        dimensions: [{ name: "date" }, { name: "sessionSource" }, { name: "eventName" }],
        metrics: [{ name: "eventCount" }],
        dimensionFilter: withEvents(["submit_inquiry", "click_line"]),
        orderBys: [{ dimension: { dimensionName: "date" } }],
        limit: 5000,
      }),
      run({
        dateRanges,
        dimensions: [{ name: "eventName" }],
        metrics: [{ name: "eventCount" }],
        dimensionFilter: withHostFilter(notTestInquiry),
        orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
        limit: 50,
      }),
      // 看過商品／作品頁的工作階段（不帶維度 → 工作階段自動去重）
      run({
        dateRanges,
        metrics: [{ name: "sessions" }],
        dimensionFilter: withHostFilter({
          orGroup: {
            expressions: ["/products", "/showcase"].map((v) => ({
              filter: { fieldName: "pagePath", stringFilter: { matchType: "BEGINS_WITH", value: v } },
            })),
          },
        }),
      }),
      // 點 LINE 或正式詢價的工作階段（去重）
      run({
        dateRanges,
        metrics: [{ name: "sessions" }],
        dimensionFilter: withEvents(["click_line", "submit_inquiry"]),
      }),
      // 查核用：所有網域（不篩選），看得到哪些被排除
      run({
        dateRanges,
        dimensions: [{ name: "hostName" }],
        metrics: [{ name: "sessions" }],
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: 20,
      }),
      // 查核用：正式網域上被排除的 /admin 流量
      run({
        dateRanges,
        metrics: [{ name: "screenPageViews" }, { name: "sessions" }],
        dimensionFilter: { andGroup: { expressions: [hostIsProd(), adminPage] } },
      }),
    ]);

  const totals = buildTotals(totalsRep, evRep);
  const prev = buildTotals(prevTotalsRep, prevEvRep);
  const trend = fillTrend(trendRep, period.start, period.end);
  const dates = trend.rows.filter((t) => t.users !== null).map((t) => t.date);

  const sessionSum = (rep: Ga4Report) => Number(rep.rows?.[0]?.metricValues?.[0]?.value ?? 0) || 0;
  const evStats = parseEventStats(evRep);

  const sourceMap = new Map<string, number>();
  for (const r of sessionsRep.rows ?? []) {
    const s = r.dimensionValues?.[0]?.value || "(direct)";
    sourceMap.set(s, (sourceMap.get(s) ?? 0) + Number(r.metricValues?.[0]?.value ?? 0));
  }

  return {
    period,
    timeZone: todayRep.metadata?.timeZone ?? totalsRep.metadata?.timeZone ?? null,
    todayUsers: Number(todayRep.rows?.[0]?.metricValues?.[0]?.value ?? 0) || 0,
    totals,
    prev,
    funnel: {
      sessions: totals.sessions,
      productSessions: sessionSum(productRep),
      calcPageSessions: evStats["view_calculator"]?.sessions ?? 0,
      calcSessions: totals.calc.sessions,
      ctaSessions: sessionSum(ctaRep),
      lineSessions: totals.line.sessions,
      inquirySessions: totals.inquiry.sessions,
    },
    channels: buildChannels(sessionsRep),
    topPages: (pagesRep.rows ?? []).map((r) => ({
      path: r.dimensionValues?.[0]?.value ?? "",
      views: Number(r.metricValues?.[0]?.value ?? 0) || 0,
    })),
    sources: [...sourceMap.entries()]
      .map(([source, sessions]) => ({ source, sessions }))
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 5),
    topEvents: (eventsRankRep.rows ?? []).slice(0, 10).map((r) => ({
      name: r.dimensionValues?.[0]?.value ?? "",
      count: Number(r.metricValues?.[0]?.value ?? 0) || 0,
    })),
    trend: trend.rows,
    trendGaDays: trend.gaDays,
    facebook: buildSocial(sessionsRep, socialEventsRep, fbTrendSessionsRep, fbTrendEventsRep, dates, isFacebookSource),
    // ponytail: IG 與 FB 共用同一批 GA4 查詢、組裝函式與型別，只換來源判斷
    instagram: buildSocial(sessionsRep, socialEventsRep, fbTrendSessionsRep, fbTrendEventsRep, dates, isInstagramSource),
    episodes: buildEpisodes(sessionsRep, socialEventsRep),
    utmQuality: buildUtmQuality(sessionsRep),
    hosts: (hostsRep.rows ?? []).map((r) => ({
      host: r.dimensionValues?.[0]?.value ?? "",
      sessions: Number(r.metricValues?.[0]?.value ?? 0) || 0,
    })),
    backendInquiries,
    adminTraffic: {
      views: Number(adminRep.rows?.[0]?.metricValues?.[0]?.value ?? 0) || 0,
      sessions: Number(adminRep.rows?.[0]?.metricValues?.[1]?.value ?? 0) || 0,
    },
    fetchedAt: new Date().toISOString(),
  };
}
