import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { emptyYtStore } from "@/lib/youtube";
import { exchangeCode, revoke, YT_SCOPES, ytClient, YtError } from "@/lib/youtubeApi";
import { checkState, loadYt, purgeYt, saveAuth, saveYt, seal, ytMissingEnv } from "@/lib/youtubeStore";

// Google 授權完成後導回這裡。瀏覽器導向無法帶後台密碼，所以用「簽章 state＋發起瀏覽器的 HttpOnly cookie」確認是已登入的管理者發起。
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const done = (result: string) => {
    const res = NextResponse.redirect(`${url.origin}/admin/analytics?youtube=${result}`, 303);
    res.cookies.set("yt_oauth", "", { path: "/api/admin/youtube", maxAge: 0 });
    return res;
  };
  if (ytMissingEnv().length) return done("config");
  if (!checkState(url.searchParams.get("state") ?? "", request.cookies.get("yt_oauth")?.value ?? "")) return done("expired");
  if (url.searchParams.get("error")) return done("denied");
  const code = url.searchParams.get("code");
  if (!code) return done("expired");
  let refresh = "";
  try {
    const t = await exchangeCode(code, `${url.origin}/api/admin/youtube/callback`);
    refresh = t.refresh_token ?? "";
    const granted = (t.scope ?? "").split(" ");
    if (!refresh || !YT_SCOPES.every((s) => granted.includes(s))) {
      await revoke(refresh || t.access_token);
      return done("scope");
    }
    const channel = await ytClient(t.access_token, async () => t.access_token).channel();
    if (!channel?.uploads) {
      await revoke(refresh);
      return done("nochannel");
    }
    const old = await loadYt();
    // 換成別的頻道：舊頻道的資料不能混在一起，先刪除
    if (old.channel && old.channel.id !== channel.id) await purgeYt();
    const now = new Date().toISOString();
    const { uploads, ...info } = channel;
    const base = old.channel?.id === channel.id ? old : emptyYtStore();
    await saveAuth({ id: randomUUID(), box: seal(refresh) });
    await saveYt({ ...base, channel: info, uploads, connectedAt: now, verifiedAt: now, invalidSince: undefined, lastSync: base.lastSync?.okAt ? { ...base.lastSync, ok: true, message: "已重新授權", kind: undefined, retryAfter: undefined } : null });
    return done("ok");
  } catch (e) {
    const kind = e instanceof YtError ? e.kind : "other";
    console.error("YouTube connect failed:", kind);
    return done(kind === "disabled" || kind === "config" || kind === "quota" ? kind : "failed");
  }
}
