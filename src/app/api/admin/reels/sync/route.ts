import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { fetchMetrics, kindOf, listReels, metaReady, scrub } from "@/lib/metaReels";
import { privateStoreReady } from "@/lib/privateStore";
import { applyCapture, dueWindows, recordError, upsertVideo, type ErrKind, type Metrics } from "@/lib/reels";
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
  if (!metaReady()) return NextResponse.json({ error: "尚未設定 META_PAGE_ACCESS_TOKEN（設定後需重新部署）" }, { status: 503 });
  // ?all=1（後台按鈕）更新全部最新累計；排程只抓到期的，每天另做一次完整更新。
  // 沒事可做就不寫入，避免用掉私有儲存的寫入額度。
  const forced = new URL(request.url).searchParams.get("all") === "1";
  try {
    const { videos, errors: listErrors } = await listReels();
    const errors = listErrors.map((e) => `${e.platform} 清單：${e.message}`);
    const planned = await loadReels();
    const now = new Date();
    const all = forced || !planned.lastSync || now.getTime() - Date.parse(planned.lastSync.at) > 20 * 3600_000; // 每天一次的排程每次都做完整更新
    const hasNew = videos.some((v) => !planned.reels[`${v.platform}:${v.videoId}`]);
    for (const v of videos) upsertVideo(planned, v);
    // 兩個平台都因權杖／限流／網路讀不到時，只試到期的快照，不做整批更新
    const blocked = listErrors.length === 2 && listErrors.every((e) => ["token", "rate", "network"].includes(e.kind));
    // 清單讀不到時，已知影片到期的快照仍然要試，並把失敗原因記在該影片上
    const targets = Object.values(planned.reels)
      .filter((r) => (all && !blocked) || dueWindows(r, now).length)
      // 到期的排最前面，一次最多 60 支，避免超過函式時限
      .sort((a, b) => dueWindows(b, now).length - dueWindows(a, now).length || b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, 60);

    const results: { id: string; metrics?: Metrics; returned?: string[]; error?: string; kind?: ErrKind; at: Date }[] = [];
    for (let i = 0; i < targets.length; i += 5)
      await Promise.all(
        targets.slice(i, i + 5).map(async (r) => {
          try {
            const { metrics, returned } = await fetchMetrics(r.platform, r.videoId);
            results.push({ id: r.id, metrics, returned, at: new Date() });
          } catch (e) {
            results.push({ id: r.id, error: scrub((e as Error).message), kind: kindOf(e), at: new Date() });
          }
        }),
      );

    if (!targets.length && !hasNew && !errors.length) return NextResponse.json({ checked: 0, snapshots: 0, failed: 0, errors });

    // 抓完才重新讀取再套用，縮小與後台編輯互相覆蓋的時間窗
    const store = await loadReels();
    for (const v of videos) upsertVideo(store, v);
    let snapshots = 0;
    let failed = 0;
    let newInfo = hasNew;
    for (const x of results) {
      const r = store.reels[x.id];
      if (!r) continue;
      if (x.metrics && x.metrics.views !== null) {
        snapshots += applyCapture(r, x.metrics, x.at, "meta_api").length;
        newInfo = true;
      } else {
        failed++;
        if (dueWindows(r, x.at).some((w) => !r.errors[w])) newInfo = true;
        recordError(r, x.error ?? `Meta 沒有回傳這支影片的播放量｜${x.returned?.length ? `只回傳：${x.returned.join("、")}` : "回傳空資料"}`.slice(0, 300), x.at);
        if (x.metrics) applyCapture(r, x.metrics, x.at, "meta_api");
      }
    }
    const summary = { checked: results.length, snapshots, failed, errors };
    const first = errors[0] ?? results.find((x) => x.error)?.error;
    // 權杖失效最優先顯示
    const kinds = [...listErrors.map((e) => e.kind), ...results.flatMap((x) => (x.kind ? [x.kind] : []))];
    const kind = kinds.includes("token") ? "token" : kinds[0];
    const platforms = Object.fromEntries(
      (["FB", "IG"] as const).map((p) => {
        const bad = listErrors.find((e) => e.platform === p);
        return [p, { ok: !bad, message: bad?.message ?? "" }];
      }),
    );
    const message = `檢查 ${results.length} 支、新快照 ${snapshots}、失敗 ${failed}${first ? `｜${first}` : ""}`;
    const unchanged = !newInfo && !!store.lastSync && !store.lastSync.ok && store.lastSync.message === message;
    if (!unchanged) store.lastSync = { at: new Date().toISOString(), ok: !errors.length && !failed, kind, platforms, message };
    // 同一個錯誤持續發生（例如權杖失效）時不重複寫入，省下私有儲存的寫入額度
    if (unchanged) return NextResponse.json(summary);
    await saveReels(store);
    return NextResponse.json(summary);
  } catch (e) {
    const message = scrub((e as Error).message).slice(0, 300);
    console.error("Reel sync failed:", message);
    try {
      const store = await loadReels();
      const now = new Date();
      // 同一個錯誤且沒有到期快照時不重複寫入
      if (store.lastSync?.message !== message || Object.values(store.reels).some((r) => dueWindows(r, now).length)) {
        for (const r of Object.values(store.reels)) recordError(r, message, now);
        store.lastSync = { at: now.toISOString(), ok: false, message, kind: kindOf(e) };
        await saveReels(store);
      }
    } catch {}
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
