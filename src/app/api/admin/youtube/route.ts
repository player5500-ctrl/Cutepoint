import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { privateStoreReady } from "@/lib/privateStore";
import { takeLock } from "@/lib/syncLock";
import { setLinks } from "@/lib/works";
import { mustPurge, purgeDate, YT_ERR_TEXT } from "@/lib/youtube";
import { authUrl, revoke } from "@/lib/youtubeApi";
import { loadAuth, loadWorks, loadYt, newState, purgeYt, saveWorks, unseal, ytMissingEnv } from "@/lib/youtubeStore";

export const dynamic = "force-dynamic";

function guard(request: Request) {
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD 未設定" }, { status: 503 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  return null;
}

// 回傳內容不含任何權杖，只有「是否已連接」
async function view() {
  const auth = await loadAuth();
  let store = await loadYt();
  // 超過 30 天沒有成功確認授權 → 依 YouTube 政策刪除，不再顯示
  if (mustPurge(store, new Date())) {
    await purgeYt({ at: new Date().toISOString(), ok: false, kind: "auth", message: "授權超過 30 天未能確認，已依 YouTube 政策刪除數據，請重新連接" });
    store = await loadYt();
  }
  return { missingEnv: ytMissingEnv(), connected: !!auth && !!store.channel, purgeAt: store.channel && store.invalidSince ? purgeDate(store) : null, store, works: await loadWorks() };
}

export async function GET(request: Request) {
  const bad = guard(request);
  if (bad) return bad;
  try {
    return NextResponse.json(await view());
  } catch {
    return NextResponse.json({ error: "讀取 YouTube 資料失敗" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const bad = guard(request);
  if (bad) return bad;
  const body = await request.json().catch(() => ({}));
  try {
    if (body.action === "connect") {
      const missing = ytMissingEnv();
      if (missing.length) return NextResponse.json({ error: `尚未設定環境變數：${missing.join("、")}` }, { status: 503 });
      const { state, nonce } = newState();
      const url = new URL(request.url);
      const res = NextResponse.json({ url: authUrl(`${url.origin}/api/admin/youtube/callback`, state) });
      res.cookies.set("yt_oauth", nonce, { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/api/admin/youtube", maxAge: 600 });
      return res;
    }
    if (body.action === "disconnect") {
      const release = await takeLock("youtube");
      if (!release) return NextResponse.json({ error: "同步正在進行中，請稍候再解除連接" }, { status: 409 });
      try {
        const auth = await loadAuth();
        const token = auth ? unseal(auth.box) : null;
        const revoked = token ? await revoke(token) : false;
        await purgeYt();
        return NextResponse.json({ ...(await view()), revoked: revoked || !auth });
      } finally {
        await release();
      }
    }
    if (body.action === "link") {
      let next;
      try {
        next = setLinks(await loadWorks(), body.links ?? {}, body.name);
      } catch (e) {
        return NextResponse.json({ error: (e as Error).message }, { status: 400 });
      }
      await saveWorks(next);
      return NextResponse.json({ works: next });
    }
    return NextResponse.json({ error: "不支援的操作" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: YT_ERR_TEXT.other }, { status: 500 });
  }
}
