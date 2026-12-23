import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { privateStoreReady } from "@/lib/privateStore";
import { loadSocial, saveSocial } from "@/lib/socialStore";
import { guessFromFileName, mergeImport, parseSocialCsv, taipeiDate } from "@/lib/socialAnalytics";

// 週報 CSV 自動上傳：專用金鑰只能匯入貼文資料，讀不到任何後台內容
export const dynamic = "force-dynamic";

function tokenOk(request: Request) {
  const want = Buffer.from(process.env.SOCIAL_UPLOAD_TOKEN ?? "");
  const got = Buffer.from(request.headers.get("x-upload-token") ?? "");
  return want.length >= 32 && got.length === want.length && timingSafeEqual(got, want);
}

export async function POST(request: Request) {
  if (!tokenOk(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  const body = await request.json().catch(() => null);
  const { name, text } = body ?? {};
  if (typeof name !== "string" || typeof text !== "string" || text.length > 2_000_000)
    return NextResponse.json({ error: "需要 name 與 text（2MB 以內）" }, { status: 400 });
  // 資料日期必須寫在檔名，避免舊檔被當成今天的資料
  const { dataDate } = guessFromFileName(name);
  if (!dataDate || dataDate > taipeiDate()) return NextResponse.json({ error: "檔名缺少有效的資料日期" }, { status: 400 });
  try {
    const parsed = parseSocialCsv(text, { fileName: name, today: taipeiDate() });
    if (parsed.fatal || !parsed.rows.length || parsed.errors.length)
      return NextResponse.json({ error: parsed.fatal ?? "CSV 有無法解析的列，整檔未匯入", errors: parsed.errors.slice(0, 20) }, { status: 422 });
    const current = await loadSocial();
    const r = mergeImport(current, parsed, name, new Date().toISOString());
    await saveSocial(current, r.store, { name, text });
    return NextResponse.json({ added: r.added, duplicate: r.merged, dataDate });
  } catch (e) {
    console.error("Failed to upload social CSV", e);
    return NextResponse.json({ error: "儲存失敗" }, { status: 500 });
  }
}
