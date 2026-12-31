import { NextResponse } from "next/server";
import { loadLeads, saveLeads } from "@/lib/leadStore";
import { COMMENT_SOURCES, fetchComments, kindOf, metaReady, missingCommentScopes, ownAccounts, scrub } from "@/lib/metaReels";
import { mergeComments, type Incoming, type SourceState } from "@/lib/leads";
import { privateStoreReady } from "@/lib/privateStore";
import { backoffMs } from "@/lib/reels";
import { loadReels } from "@/lib/reelStore";
import { syncAllowed } from "@/lib/syncAuth";
import { takeLock } from "@/lib/syncLock";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 留言增量同步：影片成效快照優先（先跑 reels/sync；任一方限流中就不讀留言）
export async function POST(request: Request) {
  if (!syncAllowed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  if (!metaReady()) return NextResponse.json({ error: "尚未設定 META_PAGE_ACCESS_TOKEN" }, { status: 503 });
  let release: (() => Promise<void>) | null;
  try {
    release = await takeLock();
  } catch {
    return NextResponse.json({ error: "無法取得同步狀態，請稍後再試" }, { status: 503 });
  }
  if (!release) return NextResponse.json({ error: "同步正在進行中，請稍候再試" }, { status: 409 });
  try {
    return await run();
  } catch (e) {
    // 只記錯誤訊息（已遮蔽權杖），不記留言內容
    console.error("Lead sync failed:", scrub((e as Error).message).slice(0, 200));
    return NextResponse.json({ error: "留言同步失敗，既有資料未變動" }, { status: 502 });
  } finally {
    await release();
  }
}

async function run() {
  const [before, reels] = await Promise.all([loadLeads(), loadReels()]);
  const now = Date.now();
  const incoming: Incoming[] = [];
  const sync: Partial<Record<"FB" | "IG", SourceState>> = {};
  const cursors = { ...before.cursors };
  const skipped: string[] = [];
  let scopes: Record<"FB" | "IG", string[]> | null = null;
  let tried = false;

  for (const platform of ["FB", "IG"] as const) {
    const old = before.sync[platform];
    const at = new Date().toISOString();
    const wait = Math.max(Date.parse(old?.retryAfter ?? "") || 0, Date.parse(reels.lastSync?.platforms?.[platform]?.retryAfter ?? "") || 0);
    if (wait > now) {
      skipped.push(`${platform}：Meta 限流中，稍後自動重試`);
      continue;
    }
    // 不頻繁呼叫：成功後 5 分鐘內不重讀
    if (old?.ok && now - Date.parse(old.at) < 5 * 60_000) {
      skipped.push(`${platform}：剛同步過`);
      continue;
    }
    tried = true;
    try {
      scopes ??= await missingCommentScopes();
      if (scopes[platform].length) {
        sync[platform] = { ok: false, at, okAt: old?.okAt, kind: "permission", message: `權杖缺少權限：${scopes[platform].join("、")}` };
        continue;
      }
      const own = await ownAccounts(platform);
      let hidden = 0;
      const hiddenPosts: NonNullable<SourceState["hiddenPosts"]> = [];
      let truncated = 0;
      const errors: string[] = [];
      let sources = 0;
      for (const { key, platform: p } of COMMENT_SOURCES) {
        if (p !== platform) continue;
        try {
          const latest = await fetchComments(key, own);
          incoming.push(...latest.comments);
          hidden += latest.hidden;
          hiddenPosts.push(...latest.hiddenPosts);
          truncated += latest.truncated;
          sources++;
          // 歷史補抓（最低優先）：每次多讀一頁較舊的貼文
          if (cursors[key] !== "done") {
            const from = cursors[key] || latest.next;
            if (!from) cursors[key] = "done";
            else {
              const older = await fetchComments(key, own, from);
              incoming.push(...older.comments);
              cursors[key] = older.next || "done";
            }
          }
        } catch (e) {
          if (kindOf(e) !== "unsupported") throw e;
          errors.push(scrub((e as Error).message));
        }
      }
      if (!sources) sync[platform] = { ok: false, at, okAt: old?.okAt, kind: "unsupported", message: errors[0] ?? "Meta 不支援讀取" };
      else if (hidden && !incoming.some((c) => c.platform === platform)) {
        sync[platform] = { ok: false, at, okAt: old?.okAt, kind: "permission", message: `Meta 顯示有 ${hidden} 則貼文有留言，但讀不到內容（多半是權限或應用程式存取層級不足）`, hiddenPosts };
      } else {
        const notes = [errors.length ? "部分來源讀取失敗" : "", hidden ? `${hidden} 則貼文的留言讀不到` : "", truncated ? `${truncated} 則貼文留言超過 50 則，只讀最新 50 則` : ""].filter(Boolean);
        sync[platform] = { ok: true, at, okAt: at, message: notes.join("；"), hiddenPosts };
      }
    } catch (e) {
      const kind = kindOf(e);
      const rateCount = kind === "rate" ? (old?.rateCount ?? 0) + 1 : 0;
      sync[platform] = {
        ok: false, at, okAt: old?.okAt, kind, message: scrub((e as Error).message).slice(0, 200), rateCount,
        retryAfter: kind === "rate" ? new Date(Date.now() + backoffMs(rateCount)).toISOString() : undefined,
      };
    }
  }

  if (!tried) return NextResponse.json({ added: 0, errors: skipped });
  // 抓完才重新讀取再套用，避免蓋掉這段時間在後台做的修改
  const store = await loadLeads();
  const added = mergeComments(store, incoming);
  store.sync = { ...store.sync, ...sync };
  store.cursors = cursors;
  await saveLeads(store);
  const errors = [...skipped, ...Object.entries(sync).filter(([, s]) => !s.ok).map(([p, s]) => `${p}：${s.message}`)];
  return NextResponse.json({ added, errors });
}
