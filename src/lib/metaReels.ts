// Meta Graph API 取得 FB／IG Reels。只讀不寫；權杖只在伺服器端使用，不會回傳給瀏覽器或寫進紀錄。
// 環境變數：META_PAGE_ACCESS_TOKEN（粉專存取權杖；舊名 META_PAGE_TOKEN 仍可用）、
//           META_PAGE_ID、META_IG_USER_ID（沒設定時由權杖自動查出）。
import { classify, num, parseFb, parseIg, type ErrKind, type Metrics, type VideoInfo } from "@/lib/reels";

const VERSION = process.env.META_API_VERSION || "v25.0";
// 只有本機測試可以改 API 位址
const BASE = (!process.env.VERCEL && process.env.META_API_BASE) || "https://graph.facebook.com";

const token = () => (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_PAGE_TOKEN || "").trim();
export const metaReady = () => !!token();

// 任何要顯示或記錄的文字都先過這裡：把權杖遮掉
export function scrub(text: string): string {
  const t = token();
  return (t ? text.split(t).join("***") : text).replace(/(access_token|input_token)=[^&\s"']+/gi, "$1=***").replace(/EAA[A-Za-z0-9]{30,}/g, "***");
}

export const KIND_TEXT: Record<ErrKind, string> = {
  token: "權杖失效或過期，請重新產生權杖並更新 Vercel 的 META_PAGE_ACCESS_TOKEN，再重新部署",
  permission: "權杖權限不足",
  rate: "Meta 暫時限制呼叫次數，稍後會自動重試",
  unsupported: "Meta 不支援這個指標或參數",
  notfound: "找不到這個粉專／帳號／影片，或權杖無權讀取（請檢查 META_PAGE_ID、META_IG_USER_ID）",
  network: "連不上 Meta",
  other: "Meta 回傳錯誤",
};

export class MetaError extends Error {
  kind: ErrKind;
  constructor(kind: ErrKind, message: string) {
    super(scrub(message).slice(0, 300));
    this.kind = kind;
  }
}
export const kindOf = (e: unknown): ErrKind => (e instanceof MetaError ? e.kind : "other");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function graph(path: string): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/${VERSION}/${path}`, {
      headers: { Authorization: `Bearer ${token()}` },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // 不帶原始錯誤（可能含網址）
    throw new MetaError("network", "連不上 Meta（逾時或網路問題）");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error ?? {};
    const kind = res.status === 401 ? "token" : classify(e.code, e.error_subcode);
    throw new MetaError(kind, `${KIND_TEXT[kind]}｜Meta ${res.status}${e.code ? ` #${e.code}` : ""}：${String(e.message ?? "未知錯誤")}`);
  }
  return json;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const values = (json: any): Record<string, unknown> => Object.fromEntries((json.data ?? []).map((d: any) => [d.name, d.total_value?.value ?? d.values?.[0]?.value]));
// IG Reels 可用指標（Meta 文件，2026-10 查核）。完播率、單支新增追蹤 Meta 不提供。
export const IG_METRICS = ["views", "reach", "likes", "comments", "shares", "ig_reels_avg_watch_time", "ig_reels_video_view_total_time", "reels_skip_rate"];
const IG_REQUIRED = "views";

const idOf = (name: string, v: string | undefined) => {
  const s = (v ?? "").trim();
  if (s && !/^\d+$/.test(s)) throw new MetaError("notfound", `${name} 格式不正確（應為純數字）`);
  return s;
};
async function pageId(): Promise<string> {
  return idOf("META_PAGE_ID", process.env.META_PAGE_ID) || String((await graph("me?fields=id")).id);
}
async function igUserId(page: string): Promise<string> {
  return idOf("META_IG_USER_ID", process.env.META_IG_USER_ID) || String((await graph(`${page}?fields=instagram_business_account`)).instagram_business_account?.id ?? "");
}

export interface ListError {
  platform: "FB" | "IG";
  kind: ErrKind;
  message: string;
}

async function fbList(page: string, limit: number): Promise<VideoInfo[]> {
  const fb = await graph(`${page}/video_reels?fields=id,description,created_time,permalink_url,length&limit=${limit}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (fb.data ?? []).map((m: any) => ({
    platform: "FB" as const,
    videoId: String(m.id),
    publishedAt: m.created_time,
    url: m.permalink_url ? new URL(m.permalink_url, "https://www.facebook.com").href : "",
    title: String(m.description ?? "").slice(0, 500),
    lengthSec: num(m.length),
  }));
}
async function igList(ig: string, limit: number): Promise<VideoInfo[]> {
  const list = await graph(`${ig}/media?fields=id,media_product_type,timestamp,permalink,caption&limit=${limit}`);
  return (list.data ?? [])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .filter((m: any) => m.media_product_type === "REELS")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((m: any) => ({ platform: "IG" as const, videoId: String(m.id), publishedAt: m.timestamp, url: m.permalink ?? "", title: String(m.caption ?? "").slice(0, 500), lengthSec: null }));
}

const asListError = (platform: "FB" | "IG", e: unknown): ListError => ({ platform, kind: kindOf(e), message: scrub((e as Error).message) });

export async function listReels(): Promise<{ videos: VideoInfo[]; errors: ListError[] }> {
  const videos: VideoInfo[] = [];
  const errors: ListError[] = [];
  let page = "";
  try {
    page = await pageId();
    videos.push(...(await fbList(page, 50)));
  } catch (e) {
    errors.push(asListError("FB", e));
  }
  try {
    const ig = await igUserId(page || (await pageId()));
    if (!ig) throw new MetaError("notfound", "粉專沒有連結 Instagram 商業帳號，或權杖缺少權限");
    videos.push(...(await igList(ig, 50)));
  } catch (e) {
    errors.push(asListError("IG", e));
  }
  return { videos, errors };
}

// IG 一次要求多個指標時，只要其中一個不支援整個請求就失敗 → 逐一測過後記住可用的（每次冷啟動重測一次）
let igSupported: string[] | null = null;
async function probeIg(id: string): Promise<{ ok: string[]; bad: { metric: string; message: string }[]; values: Record<string, unknown> }> {
  const ok: string[] = [];
  const bad: { metric: string; message: string }[] = [];
  const all: Record<string, unknown> = {};
  for (const m of IG_METRICS) {
    try {
      Object.assign(all, values(await graph(`${id}/insights?metric=${m}`)));
      ok.push(m);
    } catch (e) {
      // 權杖、限流、網路問題不是「不支援」，直接往外丟
      if (kindOf(e) !== "unsupported") throw e;
      bad.push({ metric: m, message: (e as Error).message });
    }
  }
  return { ok, bad, values: all };
}

// Meta 實際回傳了哪些指標（只列名稱與子項目，不含數值），用來說明「為什麼沒有數字」
export function describe(v: Record<string, unknown>): string[] {
  return Object.entries(v)
    .map(([k, val]) => {
      if (!val || typeof val !== "object") return val === undefined || val === null ? `${k}（空）` : k;
      const keys = Object.keys(val);
      return `${k}{${keys.length > 6 ? `${keys.length} 項` : keys.join(",")}}`;
    })
    .sort();
}

// FB 舊的觸及已停用；替代指標不在預設回應裡時另外查一次。查不到不影響其他指標。
export const FB_REACH = "post_total_media_view_unique";
let fbReachSupported: boolean | null = null;
async function fbValues(id: string): Promise<Record<string, unknown>> {
  const v = values(await graph(`${id}/video_insights`));
  if (v[FB_REACH] === undefined && v.post_impressions_unique === undefined && fbReachSupported !== false) {
    try {
      const extra = values(await graph(`${id}/video_insights?metric=${FB_REACH}`));
      if (extra[FB_REACH] !== undefined) {
        v[FB_REACH] = extra[FB_REACH];
        fbReachSupported = true;
      } else if (v.blue_reels_play_count !== undefined) fbReachSupported = false; // 有播放量卻沒有這個指標 → 不再多查
    } catch (e) {
      if (kindOf(e) === "unsupported") fbReachSupported = false;
    }
  }
  return v;
}

export async function fetchMetrics(platform: "FB" | "IG", videoId: string): Promise<{ metrics: Metrics; returned: string[] }> {
  const id = encodeURIComponent(videoId);
  if (platform === "FB") {
    const v = await fbValues(id);
    return { metrics: parseFb(v), returned: describe(v) };
  }
  try {
    const v = values(await graph(`${id}/insights?metric=${(igSupported ?? IG_METRICS).join(",")}`));
    return { metrics: parseIg(v), returned: describe(v) };
  } catch (e) {
    if (kindOf(e) !== "unsupported") throw e;
    const p = await probeIg(id);
    if (!p.ok.includes(IG_REQUIRED)) throw e;
    igSupported = p.ok;
    return { metrics: parseIg(p.values), returned: describe(p.values) };
  }
}

// ---------- 連線檢查（後台「測試連線」用；只讀，不寫入任何資料） ----------
export const WANT_SCOPES = ["pages_read_engagement", "read_insights", "instagram_basic", "instagram_manage_insights"];
export interface PlatformCheck {
  ok: boolean;
  name?: string;
  reels?: number;
  metrics?: string[]; // Meta 實際回傳的指標名稱
  unsupported?: string[];
  kind?: ErrKind;
  message?: string;
}
export interface MetaCheck {
  at: string;
  env: { token: boolean; legacyTokenName: boolean; pageId: boolean; igUserId: boolean };
  token: { ok: boolean; expiresAt: string | "never" | null; dataAccessExpiresAt: string | null; scopes: string[] | null; missingScopes: string[]; kind?: ErrKind; message?: string };
  fb: PlatformCheck;
  ig: PlatformCheck;
}

const fail = (e: unknown): PlatformCheck => ({ ok: false, kind: kindOf(e), message: scrub((e as Error).message) });
const iso = (unix: unknown) => (typeof unix === "number" && unix > 0 ? new Date(unix * 1000).toISOString() : null);

export async function checkMeta(): Promise<MetaCheck> {
  const out: MetaCheck = {
    at: new Date().toISOString(),
    env: { token: metaReady(), legacyTokenName: !process.env.META_PAGE_ACCESS_TOKEN && !!process.env.META_PAGE_TOKEN, pageId: !!process.env.META_PAGE_ID, igUserId: !!process.env.META_IG_USER_ID },
    token: { ok: false, expiresAt: null, dataAccessExpiresAt: null, scopes: null, missingScopes: [] },
    fb: { ok: false },
    ig: { ok: false },
  };
  if (!out.env.token) {
    out.token.message = "尚未設定 META_PAGE_ACCESS_TOKEN（設定後需重新部署才會生效）";
    return out;
  }
  // 權杖本身：到期日與權限（查不到不算失敗，以下方實際讀取結果為準）
  try {
    const d = (await graph(`debug_token?input_token=${encodeURIComponent(token())}`)).data ?? {};
    if (d.is_valid === false) throw new MetaError("token", `${KIND_TEXT.token}｜${String(d.error?.message ?? "")}`);
    out.token.ok = true;
    out.token.expiresAt = d.expires_at === 0 ? "never" : iso(d.expires_at);
    out.token.dataAccessExpiresAt = iso(d.data_access_expires_at);
    if (Array.isArray(d.scopes)) {
      out.token.scopes = d.scopes.map(String);
      out.token.missingScopes = WANT_SCOPES.filter((s) => !d.scopes.includes(s));
    }
  } catch {
    // 這支查詢本身可能不被允許；權杖是否有效以下方實際讀取結果為準
    out.token.message = "無法查詢到期日與權限清單（不影響讀取）";
  }

  let page = "";
  try {
    page = await pageId();
    const info = await graph(`${page}?fields=id,name`);
    const reels = await fbList(page, 10);
    out.fb = { ok: true, name: String(info.name ?? ""), reels: reels.length };
    if (reels[0]) {
      const id = encodeURIComponent(reels[0].videoId);
      out.fb.metrics = describe(values(await graph(`${id}/video_insights`)));
      // 觸及的替代指標另外測一次
      if (!out.fb.metrics.includes(FB_REACH)) {
        try {
          const extra = values(await graph(`${id}/video_insights?metric=${FB_REACH}`));
          if (extra[FB_REACH] !== undefined) out.fb.metrics.push(`${FB_REACH}（另外查詢）`);
          else out.fb.unsupported = [`${FB_REACH}（沒有回傳）`];
        } catch (e) {
          out.fb.unsupported = [`${FB_REACH}（${kindOf(e) === "unsupported" ? "不支援" : scrub((e as Error).message).slice(0, 80)}）`];
        }
      }
    }
    out.token.ok = true;
  } catch (e) {
    out.fb = fail(e);
  }
  try {
    const ig = await igUserId(page || (await pageId()));
    if (!ig) throw new MetaError("notfound", "粉專沒有連結 Instagram 商業帳號，或權杖缺少權限");
    const info = await graph(`${ig}?fields=id,username`);
    const reels = await igList(ig, 25);
    out.ig = { ok: true, name: String(info.username ?? ""), reels: reels.length };
    if (reels[0]) {
      const p = await probeIg(encodeURIComponent(reels[0].videoId));
      out.ig.metrics = p.ok;
      out.ig.unsupported = p.bad.map((b) => b.metric);
      if (p.ok.includes(IG_REQUIRED)) igSupported = p.ok;
    }
    out.token.ok = true;
  } catch (e) {
    out.ig = fail(e);
  }
  if (out.fb.kind === "token" || out.ig.kind === "token") out.token = { ...out.token, ok: false, kind: "token", message: KIND_TEXT.token };
  else if (!out.fb.ok && !out.ig.ok) out.token = { ...out.token, ok: false, message: "FB、IG 都讀不到，無法確認權杖是否有效" };
  return out;
}
