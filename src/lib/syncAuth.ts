import { timingSafeEqual } from "crypto";
import { isAuthed } from "@/lib/adminAuth";

// 排程用專用金鑰（只回傳筆數）；後台按鈕用管理密碼。正式站沒設密碼一律拒絕。
export function syncAllowed(request: Request): boolean {
  const want = Buffer.from(process.env.SOCIAL_UPLOAD_TOKEN ?? "");
  const got = Buffer.from(request.headers.get("x-upload-token") ?? "");
  if (want.length >= 32 && got.length === want.length && timingSafeEqual(got, want)) return true;
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return false;
  return isAuthed(request);
}
