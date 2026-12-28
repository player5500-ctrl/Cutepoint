import { emptyLeadStore, type LeadStore } from "@/lib/leads";
import { readPrivate, writePrivate } from "@/lib/privateStore";

// 預覽版用自己的檔案，不碰正式資料。留言只存 private store。
const DIR = process.env.VERCEL_ENV === "preview" ? "social/preview" : "social";

export async function loadLeads(): Promise<LeadStore> {
  const text = await readPrivate(`${DIR}/leads.json`);
  return text ? { ...emptyLeadStore(), ...JSON.parse(text) } : emptyLeadStore();
}

// 只留「上一版」一份可回復；刪除資料時連上一版一起覆蓋，避免刪掉的內容還留在備份裡
export async function saveLeads(next: LeadStore, purge = false) {
  const body = JSON.stringify(next);
  const old = purge ? body : await readPrivate(`${DIR}/leads.json`);
  if (old !== null) await writePrivate(`${DIR}/leads.prev.json`, old);
  await writePrivate(`${DIR}/leads.json`, body);
}
