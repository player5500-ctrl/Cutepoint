import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { privateStoreReady } from "@/lib/privateStore";

/** 市調資料含未發布作品：正式站沒設管理密碼就完全不提供 */
export function marketGuard(request: Request) {
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD 未設定" }, { status: 503 });
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  return null;
}
