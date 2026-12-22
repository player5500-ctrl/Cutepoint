import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { privateStoreReady, readPrivate, writePrivate } from "@/lib/privateStore";
import { emptyStore, mergeStores, normalizeStore, taipeiDate } from "@/lib/socialAnalytics";

// 社群貼文資料（FB／IG CSV 匯入結果、鳥事四起集數紀錄）：跨裝置共用
export const dynamic = "force-dynamic";

const STORE = "social/store.json";

function guard(request: Request) {
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 正式站沒設管理密碼時不開放
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD 未設定" }, { status: 503 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  return null;
}

const load = async () => {
  const text = await readPrivate(STORE);
  return text ? normalizeStore(JSON.parse(text)) : emptyStore();
};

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
    const current = await load();
    const merged = mergeStores(current, normalizeStore(body.store));
    // 每天第一次寫入前，保留一份當天的備份
    const backup = `social/backup/${taipeiDate()}.json`;
    if ((await readPrivate(backup)) === null) await writePrivate(backup, JSON.stringify(current));
    if (body.raw && typeof body.raw.text === "string" && body.raw.text.length <= 2_000_000) {
      const name = String(body.raw.name ?? "import.csv").replace(/[^\p{L}\p{N}._-]/gu, "_").slice(-80);
      await writePrivate(`social/raw/${Date.now()}-${name}`, body.raw.text, "text/csv; charset=utf-8");
    }
    await writePrivate(STORE, JSON.stringify(merged));
    return NextResponse.json({ store: merged });
  } catch (e) {
    console.error("Failed to save social store", e);
    return NextResponse.json({ error: "儲存失敗" }, { status: 500 });
  }
}
