// YouTube 資料、加密後的授權、跨平台作品對照：都存 private store，預覽版用自己的檔案
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { readPrivate, writePrivate } from "@/lib/privateStore";
import { emptyWorkStore, type WorkStore } from "@/lib/works";
import { emptyYtStore, type YtStore } from "@/lib/youtube";

const DIR = process.env.VERCEL_ENV === "preview" ? "social/preview" : "social";
const secret = () => (process.env.YOUTUBE_TOKEN_KEY ?? "").trim();
const key = (use: string) => createHash("sha256").update(`${use}:${secret()}`).digest();

/** 三個環境變數齊全才能連接；回傳缺少的名稱（不含值） */
export const ytMissingEnv = () => [
  ...(process.env.YOUTUBE_CLIENT_ID?.trim() ? [] : ["YOUTUBE_CLIENT_ID"]),
  ...(process.env.YOUTUBE_CLIENT_SECRET?.trim() ? [] : ["YOUTUBE_CLIENT_SECRET"]),
  ...(secret().length >= 32 ? [] : ["YOUTUBE_TOKEN_KEY（至少 32 字元）"]),
];

export interface YtAuth { id: string; box: string } // id：這次授權的代號；box：加密後的 Refresh Token

export function seal(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key("token"), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}
export function unseal(box: string): string | null {
  try {
    const [iv, tag, data] = box.split(".").map((x) => Buffer.from(x, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key("token"), iv, { authTagLength: 16 });
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch {
    return null; // 金鑰換過或檔案損壞 → 當成需要重新授權
  }
}

// OAuth state：10 分鐘有效、簽章，且必須與發起授權的瀏覽器 cookie 相符（防 CSRF）
const sign = (s: string) => createHmac("sha256", key("state")).update(s).digest("base64url");
export function newState(now = Date.now()) {
  const nonce = randomBytes(24).toString("base64url");
  const body = `${now + 600_000}.${nonce}`;
  return { nonce, state: `${body}.${sign(body)}` };
}
export function checkState(state: string, nonce: string, now = Date.now()): boolean {
  const [exp, n, sig] = state.split(".");
  if (!exp || !n || !sig || !nonce || n !== nonce || !(Number(exp) > now)) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(`${exp}.${n}`));
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function loadAuth(): Promise<YtAuth | null> {
  return JSON.parse((await readPrivate(`${DIR}/youtube-auth.json`)) ?? "null");
}
export const saveAuth = (a: YtAuth | null) => writePrivate(`${DIR}/youtube-auth.json`, JSON.stringify(a));

export async function loadYt(): Promise<YtStore> {
  const text = await readPrivate(`${DIR}/youtube.json`);
  return text ? { ...emptyYtStore(), ...JSON.parse(text) } : emptyYtStore();
}
// 留「上一版」一份可回復；依政策刪除時連上一版一起清掉
export async function saveYt(next: YtStore, purge = false) {
  const body = JSON.stringify(next);
  const old = purge ? body : await readPrivate(`${DIR}/youtube.json`);
  if (old !== null) await writePrivate(`${DIR}/youtube.prev.json`, old);
  await writePrivate(`${DIR}/youtube.json`, body);
}

export async function loadWorks(): Promise<WorkStore> {
  const text = await readPrivate(`${DIR}/works.json`);
  return text ? { ...emptyWorkStore(), ...JSON.parse(text) } : emptyWorkStore();
}
export const saveWorks = (w: WorkStore) => writePrivate(`${DIR}/works.json`, JSON.stringify(w));

/** 解除連接或授權失效滿 30 天：刪除授權、影片數據、上一版備份與 YouTube 的作品對照 */
export async function purgeYt(lastSync: YtStore["lastSync"] = null) {
  await saveAuth(null);
  await saveYt({ ...emptyYtStore(), lastSync }, true);
  const w = await loadWorks();
  const links = Object.fromEntries(Object.entries(w.links).filter(([k]) => !k.startsWith("YT:")));
  if (Object.keys(links).length !== Object.keys(w.links).length) await saveWorks({ ...w, links });
}
