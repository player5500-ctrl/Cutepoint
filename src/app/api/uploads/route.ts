import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { isAuthed } from "@/lib/adminAuth";
import { isUploadPath, MAX_UPLOAD_BYTES } from "@/lib/uploads";

// 客戶附件是個資，使用獨立的 private Blob store
const token = () => process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;

// 客戶瀏覽器直傳 Blob（避開 Vercel 函式 4.5MB 請求上限）
// ponytail: 未限流，遭濫用時再加驗證碼或 rate limit
export async function POST(request: Request) {
  if (!token()) {
    return NextResponse.json({ error: "Upload not configured" }, { status: 503 });
  }
  try {
    const body = (await request.json()) as HandleUploadBody;
    const result = await handleUpload({
      token: token(),
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!isUploadPath(pathname)) throw new Error("Invalid file");
        return { maximumSizeInBytes: MAX_UPLOAD_BYTES };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Upload failed", error);
    return NextResponse.json({ error: "Upload failed" }, { status: 400 });
  }
}

// 後台下載附件（需管理密碼）
export async function GET(request: Request) {
  if (!isAuthed(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const pathname = new URL(request.url).searchParams.get("pathname");
  if (!token() || !isUploadPath(pathname)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const file = await get(pathname, { access: "private", token: token() });
  if (!file?.stream) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new Response(file.stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment",
      "Cache-Control": "private, no-store",
    },
  });
}
