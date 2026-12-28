import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { checkMeta } from "@/lib/metaReels";

// Meta 連線檢查：只讀、不寫入；回傳內容不含權杖
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD 未設定" }, { status: 503 });
  try {
    return NextResponse.json(await checkMeta());
  } catch {
    return NextResponse.json({ error: "連線檢查失敗" }, { status: 500 });
  }
}
