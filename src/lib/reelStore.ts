import { readPrivate, writePrivate } from "@/lib/privateStore";
import { emptyReelStore, type ReelStore } from "@/lib/reels";
import { taipeiDate } from "@/lib/socialAnalytics";

// 預覽版用自己的檔案，不碰正式資料
const DIR = process.env.VERCEL_ENV === "preview" ? "social/preview" : "social";

export async function loadReels(): Promise<ReelStore> {
  const text = await readPrivate(`${DIR}/reels.json`);
  return text ? { ...emptyReelStore(), ...JSON.parse(text) } : emptyReelStore();
}

// 每天第一次寫入前備份舊內容
export async function saveReels(next: ReelStore) {
  const backup = `${DIR}/backup/reels-${taipeiDate()}.json`;
  if ((await readPrivate(backup)) === null) {
    const old = await readPrivate(`${DIR}/reels.json`);
    if (old !== null) await writePrivate(backup, old);
  }
  await writePrivate(`${DIR}/reels.json`, JSON.stringify(next));
}
