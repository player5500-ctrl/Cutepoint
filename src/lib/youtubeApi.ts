// YouTube Data API v3＋Analytics API（唯讀）。權杖只在伺服器記憶體中使用，不回傳瀏覽器、不寫進紀錄。
import { classifyYt, parseVideo, reportRows, toMetrics, YT_ERR_TEXT, YT_METRICS, type YtErrKind, type YtInfo, type YtMetrics } from "@/lib/youtube";

export const YT_SCOPES = ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/yt-analytics.readonly"];
// 只有本機測試可以改 API 位址
const TEST = (!process.env.VERCEL && process.env.YOUTUBE_API_BASE) || "";
const URLS = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: TEST ? `${TEST}/token` : "https://oauth2.googleapis.com/token",
  revoke: TEST ? `${TEST}/revoke` : "https://oauth2.googleapis.com/revoke",
  data: TEST ? `${TEST}/youtube/v3` : "https://www.googleapis.com/youtube/v3",
  reports: TEST ? `${TEST}/v2/reports` : "https://youtubeanalytics.googleapis.com/v2/reports",
};
const client = () => ({ client_id: (process.env.YOUTUBE_CLIENT_ID ?? "").trim(), client_secret: (process.env.YOUTUBE_CLIENT_SECRET ?? "").trim() });

const scrub = (t: string) => {
  const s = client().client_secret;
  return (s ? t.split(s).join("***") : t).replace(/ya29\.[\w.-]+|1\/\/[\w-]+|GOCSPX-[\w-]+/g, "***");
};
export class YtError extends Error {
  kind: YtErrKind;
  daily: boolean; // 當日配額用完（太平洋午夜重置）
  status: number;
  constructor(kind: YtErrKind, detail = "", status = 0, daily = false) {
    super(scrub(`${YT_ERR_TEXT[kind]}${detail ? `｜${detail}` : ""}`).slice(0, 300));
    this.kind = kind;
    this.status = status;
    this.daily = daily;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function http(url: string, init: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new YtError("network"); // 不帶原始錯誤（可能含網址）
  }
  const json = await res.json().catch(() => ({}));
  if (res.ok) return json;
  const e = json.error;
  const reason = typeof e === "string" ? e : [e?.errors?.[0]?.reason, e?.status, ...(e?.details ?? []).map((d: { reason?: string }) => d.reason)].filter(Boolean).join(",");
  const message = String(typeof e === "string" ? json.error_description ?? e : e?.message ?? "");
  throw new YtError(classifyYt(res.status, reason, message), `${res.status} ${[reason, message].filter(Boolean).join(" ")}`.slice(0, 160), res.status, /quotaExceeded|dailyLimit/i.test(reason));
}

export function authUrl(redirectUri: string, state: string) {
  return `${URLS.auth}?${new URLSearchParams({
    client_id: client().client_id, redirect_uri: redirectUri, response_type: "code", scope: YT_SCOPES.join(" "),
    access_type: "offline", prompt: "consent select_account", state,
  })}`;
}
const form = (data: Record<string, string>) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data).toString() });
export const exchangeCode = (code: string, redirectUri: string): Promise<{ access_token: string; refresh_token?: string; scope?: string }> =>
  http(URLS.token, form({ ...client(), code, redirect_uri: redirectUri, grant_type: "authorization_code" }));
/** 用 Refresh Token 換新的 Access Token；換得到就代表授權仍有效 */
export const refreshAccess = async (refresh: string): Promise<string> =>
  (await http(URLS.token, form({ ...client(), refresh_token: refresh, grant_type: "refresh_token" }))).access_token;
/** 撤銷授權；Google 說權杖已失效也算完成 */
export async function revoke(token: string): Promise<boolean> {
  try {
    await http(URLS.revoke, form({ token }));
    return true;
  } catch (e) {
    return (e as YtError).status === 400;
  }
}

/** 綁定一次同步用的權杖；途中過期（401）會自動換新並重試一次 */
export function ytClient(access: string, renew: () => Promise<string>) {
  let token = access;
  let calls = 0;
  const get = async (url: string) => {
    const once = () => { calls++; return http(url, { headers: { Authorization: `Bearer ${token}` } }); };
    try {
      return await once();
    } catch (e) {
      if ((e as YtError).status !== 401) throw e;
      token = await renew();
      return once();
    }
  };
  const data = (path: string, q: Record<string, string>) => get(`${URLS.data}/${path}?${new URLSearchParams(q)}`);
  const report = async (q: Record<string, string>) => reportRows(await get(`${URLS.reports}?${new URLSearchParams({ ids: "channel==MINE", ...q })}`));

  // 某個指標不支援時整個請求會失敗（400）→ 退回只查基本指標，其餘顯示「暫無資料」
  // 依報表種類分開記：影片排行不支援不代表單支影片也不支援
  const basicOnly = new Set<string>();
  const BASIC = ["views", "averageViewDuration", "likes", "comments", "shares", "subscribersGained", "subscribersLost"];
  const metricReport = async (q: Record<string, string>) => {
    const type = q.dimensions ?? "";
    if (!basicOnly.has(type)) {
      try {
        return await report({ ...q, metrics: YT_METRICS.map(([k]) => k).join(",") });
      } catch (e) {
        if ((e as YtError).status !== 400) throw e;
        const rows = await report({ ...q, metrics: BASIC.join(",") });
        basicOnly.add(type);
        return rows;
      }
    }
    return report({ ...q, metrics: BASIC.join(",") });
  };

  return {
    calls: () => calls,
    async channel() {
      const c = (await data("channels", { part: "snippet,contentDetails", mine: "true" })).items?.[0];
      return c ? { id: String(c.id), title: String(c.snippet?.title ?? ""), thumb: String(c.snippet?.thumbnails?.default?.url ?? ""), uploads: String(c.contentDetails?.relatedPlaylists?.uploads ?? "") } : null;
    },
    /** 上傳清單（每頁 50 支、1 點配額）；遇到已知影片就停，不用每次讀完整清單 */
    async uploads(playlistId: string, known: Set<string>): Promise<string[]> {
      const ids: string[] = [];
      let pageToken = "";
      // ponytail: 首次最多讀 10 頁（500 支）；頻道超過再放寬
      for (let i = 0; i < 10; i++) {
        const j = await data("playlistItems", { part: "contentDetails", playlistId, maxResults: "50", ...(pageToken ? { pageToken } : {}) });
        const page: string[] = (j.items ?? []).map((x: { contentDetails?: { videoId?: string } }) => x.contentDetails?.videoId).filter(Boolean);
        ids.push(...page);
        pageToken = j.nextPageToken ?? "";
        if (!pageToken || page.some((x) => known.has(x))) break;
      }
      return ids;
    },
    /** 影片資料與統計：每 50 支一次請求（1 點配額） */
    async videos(ids: string[]): Promise<YtInfo[]> {
      const out: YtInfo[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const j = await data("videos", { part: "snippet,contentDetails,statistics,status", id: ids.slice(i, i + 50).join(","), maxResults: "50" });
        out.push(...(j.items ?? []).map(parseVideo));
      }
      return out;
    },
    /** Analytics 目前更新到哪一天 */
    async dataThrough(startDate: string, endDate: string): Promise<string> {
      return (await metricReport({ startDate, endDate, dimensions: "day" })).map((r) => String(r.day)).sort().at(-1) ?? "";
    },
    // ponytail: 熱門影片報表一次最多 200 支；更多影片的累計分析會顯示「暫無資料」
    async lifetime(startDate: string, endDate: string): Promise<Map<string, YtMetrics>> {
      return new Map((await metricReport({ startDate, endDate, dimensions: "video", sort: "-views", maxResults: "200" })).map((r) => [String(r.video), toMetrics(r)]));
    },
    // 實測（2026-12-29）：「video,creatorContentType」一次查全部會被拒絕（400），文件雖有列；只能一支一支問
    kind: async (id: string, startDate: string, endDate: string) =>
      (await report({ startDate, endDate, dimensions: "creatorContentType", metrics: "views", filters: `video==${id}` })).map((r) => ({ ...r, video: id })),
    async window(id: string, startDate: string, endDate: string): Promise<YtMetrics | null> {
      const rows = await metricReport({ startDate, endDate, filters: `video==${id}` });
      return rows.length ? toMetrics(rows[0]) : null;
    },
    async retention(id: string, startDate: string, endDate: string): Promise<[number, number][]> {
      const rows = await report({ startDate, endDate, dimensions: "elapsedVideoTimeRatio", metrics: "audienceWatchRatio", filters: `video==${id}` });
      return rows.flatMap((r): [number, number][] => (typeof r.audienceWatchRatio === "number" ? [[Number(r.elapsedVideoTimeRatio), Math.round(r.audienceWatchRatio * 1000) / 1000]] : []));
    },
  };
}
