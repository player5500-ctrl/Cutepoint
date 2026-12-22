// 詢價附件規則（前端、API、後台共用）
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 5;

export type InquiryFile = { name: string; pathname: string };

const PATHNAME = /^inquiries\/[a-z0-9-]+\.(jpg|jpeg|png|webp|gif|heic|stl|obj)$/;

export const isUploadPath = (p: unknown): p is string => typeof p === "string" && PATHNAME.test(p);

export const fileExt = (name: string) => name.split(".").pop()!.toLowerCase();

export const isAllowedFile = (name: string) => isUploadPath(`inquiries/x.${fileExt(name)}`);

export function cleanFiles(input: unknown): InquiryFile[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((f) => isUploadPath(f?.pathname) && typeof f?.name === "string")
    .slice(0, MAX_UPLOAD_FILES)
    .map((f) => ({ name: f.name.slice(0, 120), pathname: f.pathname }));
}
