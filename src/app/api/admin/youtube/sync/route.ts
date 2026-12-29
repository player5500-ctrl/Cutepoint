import { NextResponse } from "next/server";
import { privateStoreReady } from "@/lib/privateStore";
import { backoffMs } from "@/lib/reels";
import { syncAllowed } from "@/lib/syncAuth";
import { takeLock } from "@/lib/syncLock";
import { applyVideos, emptyYtMetrics, kindsOf, mustPurge, nextPacificMidnight, pacificDay, reportsDue, retentionDue, ytSkip } from "@/lib/youtube";
import { refreshAccess, ytClient, YtError } from "@/lib/youtubeApi";
import { loadAuth, loadYt, purgeYt, saveYt, unseal, ytMissingEnv } from "@/lib/youtubeStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!syncAllowed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  const manual = new URL(request.url).searchParams.get("all") === "1";
  try {
    // 尚未連接（或還沒設定環境變數）時，排程直接略過，不影響 FB／IG
    if (ytMissingEnv().length || !(await loadAuth())) return manual ? NextResponse.json({ error: "尚未連接 YouTube 頻道" }, { status: 409 }) : NextResponse.json({ skipped: true });
    const store = await loadYt();
    const now = new Date();
    if (!manual && !mustPurge(store, now) && ytSkip(store, now)) return NextResponse.json({ skipped: true });
    // 手動重試也要等配額重置，避免一直打 API
    if (manual && Date.parse(store.lastSync?.retryAfter ?? "") > now.getTime()) return NextResponse.json({ error: store.lastSync!.message }, { status: 429 });
    const release = await takeLock("youtube");
    if (!release) return NextResponse.json({ error: "YouTube 同步正在進行中，請稍候再試" }, { status: 409 });
    try {
      return await run(manual);
    } finally {
      await release();
    }
  } catch {
    return NextResponse.json({ error: "讀取同步狀態失敗，請稍後再試" }, { status: 503 });
  }
}

async function run(manual: boolean) {
  const started = Date.now();
  const now = new Date();
  const auth = await loadAuth();
  if (!auth) return NextResponse.json({ error: "尚未連接 YouTube 頻道" }, { status: 409 });
  const store = await loadYt();
  let snapshots = 0;
  let calls = () => 0;
  let error: YtError | null = null;
  let videosOk = false;
  // YouTube 不接受某一種報表（400）時只跳過那一種，其餘照常；授權、配額等問題才整個停下
  const unsupported: string[] = [];
  const step = async <T,>(name: string, fn: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof YtError) || e.kind !== "other" || e.status !== 400) throw e;
      unsupported.push(`${name} ${e.message.split("｜")[1] ?? ""}`);
      return undefined;
    }
  };
  try {
    const refresh = unseal(auth.box);
    if (!refresh) throw new YtError("auth");
    const renew = () => refreshAccess(refresh);
    const yt = ytClient(await renew(), renew);
    calls = yt.calls;
    store.verifiedAt = now.toISOString();
    delete store.invalidSince;

    // 1. Data API：影片清單與即時累計（24／72 小時快照用這裡的數字）
    const known = new Set(Object.keys(store.videos));
    const ids = [...new Set([...(await yt.uploads(store.uploads, manual ? new Set() : known)), ...known])];
    snapshots = applyVideos(store, ids, await yt.videos(ids), now);
    videosOk = true;

    // 2. Analytics API：延遲 48～72 小時的日報，查不到就維持「等待更新」，下次補查
    const videos = Object.values(store.videos);
    const stale = Date.now() - Date.parse(store.analyticsAt || "2000-01-01") > (manual ? 1 : 12) * 3600_000;
    if (videos.length && stale) {
      const today = pacificDay(now);
      const first = pacificDay(new Date(Math.min(...videos.map((v) => Date.parse(v.publishedAt)))));
      const at = now.toISOString();
      const through = await step("每日報表", () => yt.dataThrough(pacificDay(new Date(now.getTime() - 14 * 86400_000)), today));
      if (through && through > store.dataThrough) store.dataThrough = through;
      const all = await step("影片累計", () => yt.lifetime(first, today));
      for (const v of all ? videos : []) {
        const m = all!.get(v.id);
        if (m) v.lifetime = { from: first, to: store.dataThrough || today, at, metrics: m, final: false };
      }
      // 內容類型一支一支問，問到就不再問；還沒有的（新片分析未更新）輪流問，每次最多 25 支
      const unknown = videos.filter((v) => v.kind === "UNKNOWN").sort((a, b) => (a.kindAt ?? "").localeCompare(b.kindAt ?? ""));
      for (const v of unknown.slice(0, 25)) {
        if (Date.now() - started > 25_000) break;
        const rows = await step("內容類型", () => yt.kind(v.id, pacificDay(new Date(v.publishedAt)), today));
        if (!rows) break;
        v.kind = kindsOf(rows).get(v.id) ?? v.kind;
        v.kindAt = at;
      }
      // 函式上限 60 秒：留時間寫入，沒查完的下次繼續
      for (const { v, w, from, to } of reportsDue(store, now)) {
        if (Date.now() - started > 35_000) break;
        const m = await step("單支影片日報", () => yt.window(v.id, from, to));
        if (m === undefined) break;
        const giveUp = now.getTime() - Date.parse(`${to}T00:00:00Z`) > 8 * 86400_000;
        if (m || giveUp) v.daily[w] = { from, to, at, metrics: m ?? emptyYtMetrics(), final: true };
      }
      for (const v of retentionDue(store, now)) {
        if (Date.now() - started > 45_000) break;
        const points = await step("觀眾續看率", () => yt.retention(v.id, pacificDay(new Date(v.publishedAt)), today));
        if (!points) break;
        v.retention = { at, points };
      }
      // 有報表沒查成就不記完成時間，下次同步再試
      if (!unsupported.length) store.analyticsAt = at;
      else throw new YtError("other", unsupported.join("；"), 400);
    }
  } catch (e) {
    error = e instanceof YtError ? e : new YtError("other");
    if (!(e instanceof YtError)) console.error("YouTube sync failed:", (e as Error).name);
  }

  if (error?.kind === "auth") {
    store.invalidSince ??= now.toISOString();
    if (mustPurge(store, now)) {
      await purgeYt({ at: now.toISOString(), ok: false, kind: "auth", message: "授權超過 30 天未能確認，已依 YouTube 政策刪除數據，請重新連接" });
      return NextResponse.json({ error: "YouTube 授權已失效，數據已依政策刪除" }, { status: 502 });
    }
  }
  const retryAfter = error?.kind === "quota" ? (error.daily ? nextPacificMidnight(now) : new Date(now.getTime() + backoffMs(1)).toISOString()) : undefined;
  const count = Object.keys(store.videos).length;
  store.lastSync = {
    at: now.toISOString(), ok: !error, kind: error?.kind, retryAfter, count,
    okAt: videosOk ? now.toISOString() : store.lastSync?.okAt,
    message: error ? error.message.replace(/(?=｜|$)/, videosOk ? "（影片與觀看數已更新，分析指標未完成）" : "") : `影片 ${count} 支、新快照 ${snapshots}、API 呼叫 ${calls()} 次`,
  };
  // 同步途中若已解除連接或換頻道，不能把舊資料寫回去
  if ((await loadAuth())?.id !== auth.id) return NextResponse.json({ error: "授權已變更，請重新同步" }, { status: 409 });
  await saveYt(store);
  // 只記錯誤類別與 Google 回覆的原因（已遮蔽權杖），方便排查
  if (error) console.error("YouTube sync:", error.kind, error.message.split("｜")[1] ?? "");
  return NextResponse.json({ videos: count, snapshots, calls: calls(), errors: error ? [error.message] : [] });
}
