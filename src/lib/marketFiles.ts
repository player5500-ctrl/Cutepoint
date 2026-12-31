// AI 市調室上傳素材的規則（前後端共用，純函式）
export const FILE_TYPES: Record<string, { kind: "image" | "video" | "doc"; mime: string; max: number }> = {
  jpg: { kind: "image", mime: "image/jpeg", max: 10 }, jpeg: { kind: "image", mime: "image/jpeg", max: 10 }, png: { kind: "image", mime: "image/png", max: 10 }, webp: { kind: "image", mime: "image/webp", max: 10 },
  mp4: { kind: "video", mime: "video/mp4", max: 50 }, mov: { kind: "video", mime: "video/quicktime", max: 50 },
  txt: { kind: "doc", mime: "text/plain", max: 2 }, csv: { kind: "doc", mime: "text/csv", max: 2 }, pdf: { kind: "doc", mime: "application/pdf", max: 10 }, xlsx: { kind: "doc", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", max: 10 },
};
export const ACCEPT = Object.keys(FILE_TYPES).map((x) => `.${x}`).join(",");
export const DIRECT_MAX = 4 * 1024 * 1024; // Vercel 函式請求上限 4.5MB，超過就由瀏覽器直傳私人儲存
export const extOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";
const PATH = /^market\/(?:preview\/)?files\/[a-f0-9-]{36}\.([a-z0-9]{3,4})$/;
export const isMarketFile = (p: unknown): p is string => typeof p === "string" && Object.hasOwn(FILE_TYPES, PATH.exec(p)?.[1] ?? "");
export function sizeError(name: string, size: number): string {
  const t = Object.hasOwn(FILE_TYPES, extOf(name)) ? FILE_TYPES[extOf(name)] : null;
  if (!t) return `「${name}」格式不支援。可用：JPG、PNG、WEBP、MP4、MOV、TXT、PDF、CSV、XLSX`;
  if (!size) return `「${name}」是空檔案`;
  return size > t.max * 1024 * 1024 ? `「${name}」超過 ${t.max}MB` : "";
}

/** 看檔案開頭的位元組，確認內容真的是該格式（不相信副檔名） */
export function looksLike(ext: string, b: Uint8Array): boolean {
  const s = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  switch (ext) {
    case "jpg": case "jpeg": return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "png": return s(0, 8) === "\x89PNG\r\n\x1a\n";
    case "webp": return s(0, 4) === "RIFF" && s(8, 4) === "WEBP";
    case "mp4": return s(4, 4) === "ftyp" && s(8, 2) !== "qt";
    case "mov": return s(4, 4) === "ftyp" || ["moov", "mdat", "wide", "free"].includes(s(4, 4));
    case "pdf": return s(0, 5) === "%PDF-";
    case "xlsx": return s(0, 4) === "PK\x03\x04";
    case "txt": case "csv": return !b.includes(0) && !/^(MZ|\x7fELF|PK\x03|%PDF|GIF8|\x89PNG)/.test(s(0, 5));
    default: return false;
  }
}
/** 文字檔解碼：先試 UTF-8，不行再試 Big5（台灣常見的舊檔） */
export function decodeText(b: Uint8Array): string | null {
  for (const enc of ["utf-8", "big5"]) try { return new TextDecoder(enc, { fatal: true }).decode(b); } catch { /* 換下一種 */ }
  return null;
}
