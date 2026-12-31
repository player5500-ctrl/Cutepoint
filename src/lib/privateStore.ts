// 後台私有資料儲存：Vercel private Blob；本機開發（非 Vercel）退回 .data/ 資料夾。
// 原則：讀取失敗一律丟錯，絕不回傳空值，避免用空資料覆蓋掉歷史資料。
import fs from "fs";
import path from "path";

const token = () => process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
const localDir = () => path.join(process.cwd(), ".data");

export const privateStoreReady = () => !!token() || !process.env.VERCEL;

// 不存在 → null；讀取失敗 → throw
export async function readPrivate(pathname: string): Promise<string | null> {
  if (token()) {
    const { get } = await import("@vercel/blob");
    const res = await get(pathname, { access: "private", token: token(), useCache: false });
    if (!res) return null;
    if (!res.stream) throw new Error(`讀取 ${pathname} 失敗（${res.statusCode}）`);
    return await new Response(res.stream).text();
  }
  if (process.env.VERCEL) throw new Error("尚未設定 PRIVATE_BLOB_READ_WRITE_TOKEN");
  const file = path.join(localDir(), pathname);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : null;
}

export async function writePrivate(pathname: string, body: string | Buffer, contentType = "application/json") {
  if (token()) {
    const { put } = await import("@vercel/blob");
    await put(pathname, body, { access: "private", token: token(), addRandomSuffix: false, allowOverwrite: true, contentType });
    return;
  }
  if (process.env.VERCEL) throw new Error("尚未設定 PRIVATE_BLOB_READ_WRITE_TOKEN");
  const file = path.join(localDir(), pathname);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

// 二進位檔案（上傳素材）。不存在 → null
export async function openPrivate(pathname: string): Promise<ReadableStream<Uint8Array> | null> {
  if (token()) {
    const { get } = await import("@vercel/blob");
    return (await get(pathname, { access: "private", token: token(), useCache: false }))?.stream ?? null;
  }
  if (process.env.VERCEL) throw new Error("尚未設定 PRIVATE_BLOB_READ_WRITE_TOKEN");
  const file = path.join(localDir(), pathname);
  return fs.existsSync(file) ? new Blob([new Uint8Array(fs.readFileSync(file))]).stream() : null;
}

export async function deletePrivate(pathname: string) {
  if (token()) {
    const { del } = await import("@vercel/blob");
    await del(pathname, { token: token() });
    return;
  }
  if (!process.env.VERCEL) fs.rmSync(path.join(localDir(), pathname), { force: true });
}
