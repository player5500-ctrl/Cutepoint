import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { fetchMetrics, kindOf, listReels, metaReady, scrub } from "@/lib/metaReels";
import { privateStoreReady, readPrivate, writePrivate } from "@/lib/privateStore";
import { applyCapture, backoffMs, dueWindows, planTargets, recordError, upsertVideo, type ErrKind, type Metrics, type Platform, type PlatformSync } from "@/lib/reels";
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

// ponytail: 私有儲存沒有原子鎖，這個鎖只擋「連按兩次／排程剛好撞上」；函式最多跑 60 秒，逾 90 秒視為失效。
const LOCK = process.env.VERCEL_ENV === "preview" ? "social/preview/reels.lock" : "social/reels.lock";

export async function POST(request: Request) {
  if (!allowed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  if (!metaReady()) return NextResponse.json({ error: "尚未設定 META_PAGE_ACCESS_TOKEN（設定後需重新部署）" }, { status: 503 });
  try {
    const held = Number(await readPrivate(LOCK));
    if (held && Date.now() - held < 90_000) return NextResponse.json({ error: "同步正在進行中，請稍候再試" }, { status: 409 });
    await writePrivate(LOCK, String(Date.now()));
  } catch {
    return NextResponse.json({ error: "無法取得同步狀態，請稍後再試" }, { status: 503 });
  }
  try {
    return await run(new URL(request.url).searchParams.get("all") === "1");
  } finally {
    await writePrivate(LOCK, "0").catch(() => {});
  }
}

// manual（後台按鈕）：放寬快取時間；兩者都只抓到期與近期影片，不重查全部歷史
async function run(manual: boolean) {
  try {
    const planned = await loadReels();
    const now = new Date();
    const prevSync = planned.lastSync?.platforms ?? {};
    const cooling = (["FB", "IG"] as const).filter((p) => Date.parse(prevSync[p]?.retryAfter ?? "") > now.getTime());
    if (cooling.length === 2) {
      return NextResponse.json({ checked: 0, snapshots: 0, failed: 0, errors: cooling.map((p) => `${p}：Meta 限流中，稍後會自動重試`) });
    }
    const { videos, errors: listErrors } = await listReels(cooling);
    const errors = listErrors.map((e) => `${e.platform} 清單：${e.message}`);
    const hasNew = videos.some((v) => !planned.reels[`${v.platform}:${v.videoId}`]);
    for (const v of videos) upsertVideo(planned, v);
    // 清單讀不到時，已知影片到期的快照仍然要試，並把失敗原因記在該影片上
    const targets = planTargets(Object.values(planned.reels).filter((r) => !cooling.includes(r.platform)), now, manual);

    const results: { id: string; platform: Platform; metrics?: Metrics; returned?: string[]; error?: string; kind?: ErrKind; at: Date }[] = [];
    const limited = new Set<Platform>(listErrors.filter((e) => e.kind === "rate").map((e) => e.platform));
    for (let i = 0; i < targets.length; i += 5) {
      // 某平台開始限流就停止該平台，另一個平台繼續
      const batch = targets.slice(i, i + 5).filter((r) => !limited.has(r.platform));
      await Promise.all(
        batch.map(async (r) => {
          try {
            const { metrics, returned } = await fetchMetrics(r.platform, r.videoId);
            results.push({ id: r.id, platform: r.platform, metrics, returned, at: new Date() });
          } catch (e) {
            const kind = kindOf(e);
            if (kind === "rate") limited.add(r.platform);
            results.push({ id: r.id, platform: r.platform, error: scrub((e as Error).message), kind, at: new Date() });
          }
        }),
      );
    }

    // 抓完才重新讀取再套用，縮小與後台編輯互相覆蓋的時間窗
    const store = await loadReels();
    for (const v of videos) upsertVideo(store, v);
    let snapshots = 0;
    let failed = 0;
    for (const x of results) {
      const r = store.reels[x.id];
      if (!r) continue;
      if (x.metrics && x.metrics.views !== null) {
        snapshots += applyCapture(r, x.metrics, x.at, "meta_api").length;
      } else {
        failed++;
        recordError(r, x.error ?? `Meta 沒有回傳這支影片的播放量｜${x.returned?.length ? `只回傳：${x.returned.join("、")}` : "回傳空資料"}`.slice(0, 300), x.at);
        if (x.metrics) applyCapture(r, x.metrics, x.at, "meta_api");
      }
    }
    // FB、IG 分開記錄狀態
    const platforms = Object.fromEntries(
      (["FB", "IG"] as const).map((p): [Platform, PlatformSync] => {
        const old = (store.lastSync?.platforms?.[p] ?? { ok: true, message: "" }) as PlatformSync;
        if (cooling.includes(p)) return [p, old];
        const at = new Date().toISOString();
        const listBad = listErrors.find((e) => e.platform === p);
        const bad = listBad ?? results.find((x) => x.platform === p && x.error);
        if (limited.has(p)) {
          const rateCount = (old.rateCount ?? 0) + 1;
          return [p, { ...old, ok: false, at, kind: "rate", rateCount, retryAfter: new Date(Date.now() + backoffMs(rateCount)).toISOString(), message: "Meta 暫時限制呼叫次數" }];
        }
        const message = listBad?.message ?? (bad && "error" in bad ? bad.error ?? "" : "");
        return [p, { ok: !bad, at, okAt: listBad ? old.okAt : at, kind: bad?.kind, message }];
      }),
    );
    const summary = { checked: results.length, snapshots, failed, errors };
    const first = errors[0] ?? results.find((x) => x.error)?.error;
    // 權杖失效最優先顯示
    const kinds = [...listErrors.map((e) => e.kind), ...results.flatMap((x) => (x.kind ? [x.kind] : []))];
    const kind = kinds.includes("token") ? "token" : limited.size ? "rate" : kinds[0];
    const message = `檢查 ${results.length} 支、新快照 ${snapshots}、失敗 ${failed}${first ? `｜${first}` : ""}`;
    // 同一個錯誤持續發生（例如權杖失效）時不重複寫入，省下私有儲存的寫入額度
    const unchanged = !hasNew && !snapshots && !limited.size && !!store.lastSync && !store.lastSync.ok && store.lastSync.message === message;
    if (unchanged) return NextResponse.json(summary);
    store.lastSync = { at: new Date().toISOString(), ok: !errors.length && !failed && !limited.size, kind, platforms, message };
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
        store.lastSync = { at: now.toISOString(), ok: false, message, kind: kindOf(e), platforms: store.lastSync?.platforms };
        await saveReels(store);
      }
    } catch {}
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
