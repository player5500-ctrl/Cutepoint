import { readPrivate, writePrivate } from "@/lib/privateStore";

// ponytail: 私有儲存沒有原子鎖，這個鎖只擋「連按兩次／排程剛好撞上」；函式最多跑 60 秒，逾 90 秒視為失效。
// 影片成效同步與留言同步共用，避免同時呼叫 Meta；YouTube、AI 市調室各用自己的鎖，互不影響。
const DIR = process.env.VERCEL_ENV === "preview" ? "social/preview" : "social";

/** 取得鎖；已被占用回傳 null，否則回傳解鎖函式 */
export async function takeLock(name: "reels" | "youtube" | "market" = "reels"): Promise<(() => Promise<void>) | null> {
  const LOCK = `${DIR}/${name}.lock`;
  const held = Number(await readPrivate(LOCK));
  if (held && Date.now() - held < 90_000) return null;
  await writePrivate(LOCK, String(Date.now()));
  return () => writePrivate(LOCK, "0").catch(() => {});
}
