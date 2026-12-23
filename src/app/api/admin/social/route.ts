import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { privateStoreReady } from "@/lib/privateStore";
import { loadSocial as load, saveSocial } from "@/lib/socialStore";
import { normalizeStore } from "@/lib/socialAnalytics";

// 社群貼文資料（FB／IG CSV 匯入結果、鳥事四起集數紀錄）：跨裝置共用
export const dynamic = "force-dynamic";

function guard(request: Request) {
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 正式站沒設管理密碼時不開放
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD 未設定" }, { status: 503 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  return null;
}

export async function GET(request: Request) {
  const bad = guard(request);
  if (bad) return bad;
  try {
    return NextResponse.json({ store: await load() });
  } catch (e) {
    console.error("Failed to read social store", e);
    return NextResponse.json({ error: "讀取失敗" }, { status: 500 });
  }
}

// 與伺服器既有資料合併（不是覆蓋），另一台裝置的資料不會被洗掉；可附原始 CSV 一併保存
export async function POST(request: Request) {
  const bad = guard(request);
  if (bad) return bad;
  try {
    const body = await request.json();
    const merged = await saveSocial(await load(), normalizeStore(body.store), body.raw);
    return NextResponse.json({ store: merged });
  } catch (e) {
    console.error("Failed to save social store", e);
    return NextResponse.json({ error: "儲存失敗" }, { status: 500 });
  }
}
