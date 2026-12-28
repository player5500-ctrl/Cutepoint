// Meta Graph API 取得 FB／IG Reels。只需要一個環境變數 META_PAGE_TOKEN（粉專存取權杖），只讀不寫。
import { emptyMetrics, type Metrics, type VideoInfo } from "@/lib/reels";

const VERSION = process.env.META_API_VERSION || "v25.0";
// 只有本機測試可以改 API 位址
const BASE = (!process.env.VERCEL && process.env.META_API_BASE) || "https://graph.facebook.com";

export const metaReady = () => !!process.env.META_PAGE_TOKEN;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function graph(path: string): Promise<any> {
  const res = await fetch(`${BASE}/${VERSION}/${path}`, {
    headers: { Authorization: `Bearer ${process.env.META_PAGE_TOKEN}` },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`Meta API ${res.status}：${String(json.error?.message ?? "未知錯誤").slice(0, 200)}`);
  return json;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const values = (json: any): Record<string, unknown> => Object.fromEntries((json.data ?? []).map((d: any) => [d.name, d.total_value?.value ?? d.values?.[0]?.value]));
const sum = (o: unknown) => (o && typeof o === "object" ? Object.values(o).reduce<number>((a, v) => a + (num(v) ?? 0), 0) : null);

const IG_METRICS = "views,reach,likes,comments,shares,ig_reels_avg_watch_time";

export function parseIg(v: Record<string, unknown>): Metrics {
  const watch = num(v.ig_reels_avg_watch_time);
  const skip = num(v.reels_skip_rate);
  return {
    ...emptyMetrics(),
    views: num(v.views),
    reach: num(v.reach),
    likes: num(v.likes),
    comments: num(v.comments),
    shares: num(v.shares),
    avgWatchSec: watch === null ? null : Math.round(watch / 100) / 10,
    // Meta 提供的是「前 3 秒略過率」（估計值），留存 = 100 − 略過率
    retention3s: skip === null ? null : Math.round((100 - skip) * 10) / 10,
  };
}

export function parseFb(v: Record<string, unknown>): Metrics {
  const watch = num(v.post_video_avg_time_watched);
  const social = (v.post_video_social_actions ?? null) as Record<string, unknown> | null;
  return {
    ...emptyMetrics(),
    views: num(v.blue_reels_play_count),
    reach: num(v.post_impressions_unique),
    likes: sum(v.post_video_likes_by_reaction_type),
    comments: social ? num(social.COMMENT) : null,
    shares: social ? num(social.SHARE) : null,
    avgWatchSec: watch === null ? null : Math.round(watch / 100) / 10,
    newFollowers: num(v.post_video_followers),
  };
}

export async function listReels(): Promise<{ videos: VideoInfo[]; errors: string[] }> {
  const videos: VideoInfo[] = [];
  const errors: string[] = [];
  const page = await graph("me?fields=id,instagram_business_account");
  try {
    const fb = await graph(`${page.id}/video_reels?fields=id,description,created_time,permalink_url,length&limit=50`);
    for (const m of fb.data ?? [])
      videos.push({
        platform: "FB",
        videoId: String(m.id),
        publishedAt: m.created_time,
        url: m.permalink_url ? new URL(m.permalink_url, "https://www.facebook.com").href : "",
        title: String(m.description ?? "").slice(0, 500),
        lengthSec: num(m.length),
      });
  } catch (e) {
    errors.push(`FB 清單：${(e as Error).message}`);
  }
  const ig = page.instagram_business_account?.id;
  if (!ig) errors.push("IG：粉專沒有連結 Instagram 商業帳號，或權杖缺少權限");
  else
    try {
      const list = await graph(`${ig}/media?fields=id,media_product_type,timestamp,permalink,caption&limit=50`);
      for (const m of list.data ?? [])
        if (m.media_product_type === "REELS")
          videos.push({ platform: "IG", videoId: String(m.id), publishedAt: m.timestamp, url: m.permalink ?? "", title: String(m.caption ?? "").slice(0, 500), lengthSec: null });
    } catch (e) {
      errors.push(`IG 清單：${(e as Error).message}`);
    }
  return { videos, errors };
}

export async function fetchMetrics(platform: "FB" | "IG", videoId: string): Promise<Metrics> {
  const id = encodeURIComponent(videoId);
  if (platform === "FB") return parseFb(values(await graph(`${id}/video_insights`)));
  try {
    return parseIg(values(await graph(`${id}/insights?metric=${IG_METRICS},reels_skip_rate`)));
  } catch {
    // 略過率仍在開發中，被拒絕時退回基本指標
    return parseIg(values(await graph(`${id}/insights?metric=${IG_METRICS}`)));
  }
}
