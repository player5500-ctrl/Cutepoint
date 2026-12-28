import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { fetchMetrics, listReels, metaReady } from "@/lib/metaReels";
import { privateStoreReady } from "@/lib/privateStore";
import { applyCapture, dueWindows, recordError, upsertVideo, type Metrics } from "@/lib/reels";
import { loadReels, saveReels } from "@/lib/reelStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 排程用專用金鑰（只回傳筆數）；後台按鈕用管理密碼
function allowed(request: Request) {
  const want = Buffer.from(process.env.SOCIAL_UPLOAD_TOKEN ?? "");
  const got = Buffer.from(request.headers.get("x-upload-token") ?? "");
  if (want.length >= 32 && got.length === want.length && timingSafeEqual(got, want)) return true;
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return false;
  return isAuthed(request);
}

export async function POST(request: Request) {
  if (!allowed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  if (!metaReady()) return NextResponse.json({ error: "尚未設定 META_PAGE_TOKEN" }, { status: 503 });
  // ?all=1（後台按鈕）更新全部最新累計；排程只抓到期的，每天另做一次完整更新。
  // 沒事可做就不寫入，避免用掉私有儲存的寫入額度。
  const forced = new URL(request.url).searchParams.get("all") === "1";
  try {
    const { videos, errors } = await listReels();
    const planned = await loadReels();
    const now = new Date();
    const all = forced || !planned.lastSync || now.getTime() - Date.parse(planned.lastSync.at) > 86400_000;
    const hasNew = videos.some((v) => !planned.reels[`${v.platform}:${v.videoId}`]);
    const targets = videos
      .map((v) => upsertVideo(planned, v))
      .filter((r) => all || dueWindows(r, now).length)
      // 到期的排最前面，一次最多 60 支，避免超過函式時限
      .sort((a, b) => dueWindows(b, now).length - dueWindows(a, now).length || b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, 60);

    const results: { id: string; metrics?: Metrics; error?: string; at: Date }[] = [];
    for (let i = 0; i < targets.length; i += 5)
      await Promise.all(
        targets.slice(i, i + 5).map(async (r) => {
          try {
            const metrics = await fetchMetrics(r.platform, r.videoId);
            results.push({ id: r.id, metrics, at: new Date() });
          } catch (e) {
            results.push({ id: r.id, error: (e as Error).message, at: new Date() });
          }
        }),
      );

    if (!targets.length && !hasNew && !errors.length) return NextResponse.json({ checked: 0, snapshots: 0, failed: 0, errors });

    // 抓完才重新讀取再套用，縮小與後台編輯互相覆蓋的時間窗
    const store = await loadReels();
    for (const v of videos) upsertVideo(store, v);
    let snapshots = 0;
    let failed = 0;
    for (const x of results) {
      const r = store.reels[x.id];
      if (x.metrics && x.metrics.views !== null) snapshots += applyCapture(r, x.metrics, x.at, "meta_api").length;
      else {
        failed++;
        recordError(r, x.error ?? "API 沒有回傳播放量", x.at);
        if (x.metrics) applyCapture(r, x.metrics, x.at, "meta_api");
      }
    }
    const summary = { checked: results.length, snapshots, failed, errors };
    const first = errors[0] ?? results.find((x) => x.error)?.error;
    store.lastSync = { at: new Date().toISOString(), ok: !errors.length && !failed, message: `檢查 ${results.length} 支、新快照 ${snapshots}、失敗 ${failed}${first ? `｜${first}` : ""}` };
    await saveReels(store);
    return NextResponse.json(summary);
  } catch (e) {
    console.error("Reel sync failed", e);
    const message = (e as Error).message.slice(0, 300);
    try {
      const store = await loadReels();
      const now = new Date();
      // 同一個錯誤且沒有到期快照時不重複寫入
      if (store.lastSync?.message !== message || Object.values(store.reels).some((r) => dueWindows(r, now).length)) {
        for (const r of Object.values(store.reels)) recordError(r, message, now);
        store.lastSync = { at: now.toISOString(), ok: false, message };
        await saveReels(store);
      }
    } catch {}
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
