import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { marketGuard } from "@/lib/marketGuard";
import { decodeText, DIRECT_MAX, extOf, FILE_TYPES, isMarketFile, looksLike, sizeError } from "@/lib/marketFiles";
import { DIR } from "@/lib/marketStore";
import { deletePrivate, openPrivate, writePrivate } from "@/lib/privateStore";
import { isXlsx, readXlsx } from "@/lib/xlsx";

export const dynamic = "force-dynamic";
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** 讀出文字；讀不到就說明原因，不假裝讀過 */
function extract(ext: string, b: Buffer): { text: string; note: string } {
  if (ext === "txt" || ext === "csv") { const t = decodeText(b); return t === null ? { text: "", note: "文字編碼無法辨識，請另存為 UTF-8" } : { text: t.replace(/^\uFEFF/, "").slice(0, 8000), note: t.length > 8000 ? "只帶入前 8,000 字" : "" }; }
  if (ext === "xlsx") { const t = readXlsx(b).map((s) => s.rows.map((r) => r.filter(Boolean).join("\t")).filter(Boolean).join("\n")).filter(Boolean).join("\n\n"); return { text: t.slice(0, 8000), note: t.length > 8000 ? "只帶入前 8,000 字" : "" }; }
  if (ext === "pdf") return { text: "", note: "PDF 只保存檔案，系統沒有讀取內文，請把文字貼到內容欄" };
  return { text: "", note: FILE_TYPES[ext].kind === "image" ? "圖片可預覽保存；規則模擬看不懂畫面，請用 ChatGPT 流程" : "只能讀取片長與檔案資訊；畫面、配音、字幕與音樂都沒有分析" };
}
const valid = (ext: string, b: Buffer) => looksLike(ext, b) && (ext !== "xlsx" || isXlsx(b)) && ((ext !== "txt" && ext !== "csv") || decodeText(b) !== null);

export async function POST(request: Request) {
  const no = marketGuard(request);
  if (no) return no;
  try {
    // 1) 小檔案：直接送內容
    const name = request.headers.get("x-file-name");
    if (name !== null) {
      const file = decodeURIComponent(name), ext = extOf(file);
      if (Number(request.headers.get("content-length")) > DIRECT_MAX + 1024) return bad("檔案太大", 413);
      const b = Buffer.from(await request.arrayBuffer());
      const err = sizeError(file, b.length);
      if (err) return bad(err);
      if (b.length > DIRECT_MAX) return bad("檔案太大", 413);
      if (!valid(ext, b)) return bad(`「${file}」的內容和副檔名不符，或檔案已損壞`);
      const path = `${DIR}/files/${crypto.randomUUID()}.${ext}`;
      const info = extract(ext, b);
      await writePrivate(path, b, FILE_TYPES[ext].mime);
      return NextResponse.json({ path, kind: FILE_TYPES[ext].kind, size: b.length, ...info });
    }
    const body = await request.json();
    // 2) 大檔案直傳完成後檢查真實內容；不符就刪除
    if (body?.verify) {
      if (!isMarketFile(body.verify) || !body.verify.startsWith(`${DIR}/files/`)) return bad("檔案路徑不正確");
      const ext = extOf(body.verify), max = FILE_TYPES[ext].max * 1024 * 1024;
      const stream = await openPrivate(body.verify);
      if (!stream) return bad("找不到檔案", 404);
      const chunks: Uint8Array[] = [];
      let size = 0;
      const doc = FILE_TYPES[ext].kind === "doc";
      const reader = stream.getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > max) break; if (doc || size - value.length < 64) chunks.push(value); }
      await reader.cancel().catch(() => {});
      const b = Buffer.concat(chunks);
      if (size > max || !(doc ? valid(ext, b) : looksLike(ext, b))) { await deletePrivate(body.verify); return bad("檔案內容和副檔名不符或太大，已刪除"); }
      return NextResponse.json({ path: body.verify, kind: FILE_TYPES[ext].kind, size, ...extract(ext, b) });
    }
    // 3) 發給瀏覽器一次性的直傳權杖
    const token = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
    if (!token) return bad("這個環境只能上傳 4MB 以下的檔案", 413);
    return NextResponse.json(await handleUpload({
      token, body: body as HandleUploadBody, request,
      onBeforeGenerateToken: async (pathname) => {
        if (!isMarketFile(pathname) || !pathname.startsWith(`${DIR}/files/`)) throw new Error("Invalid file");
        const t = FILE_TYPES[extOf(pathname)];
        return { maximumSizeInBytes: t.max * 1024 * 1024, allowedContentTypes: [t.mime], addRandomSuffix: false, allowOverwrite: false };
      },
    }));
  } catch (e) {
    console.error("Market upload failed", (e as Error).message);
    return bad("上傳失敗，請再試一次");
  }
}

// 素材只能由後台讀取，不產生公開網址
export async function GET(request: Request) {
  const no = marketGuard(request);
  if (no) return no;
  const p = new URL(request.url).searchParams.get("path");
  if (!isMarketFile(p)) return bad("Not found", 404);
  const stream = await openPrivate(p).catch(() => null);
  if (!stream) return bad("Not found", 404);
  return new Response(stream, { headers: { "Content-Type": FILE_TYPES[extOf(p)].mime, "Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
}
