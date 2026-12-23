import { readPrivate, writePrivate } from "@/lib/privateStore";
import { emptyStore, mergeStores, normalizeStore, taipeiDate, type SocialStore } from "@/lib/socialAnalytics";

const STORE = "social/store.json";

export const loadSocial = async (): Promise<SocialStore> => {
  const text = await readPrivate(STORE);
  return text ? normalizeStore(JSON.parse(text)) : emptyStore();
};

// 與既有資料合併（不是覆蓋）後寫回；每天第一次寫入前先備份，可附原始 CSV
export async function saveSocial(current: SocialStore, incoming: SocialStore, raw?: { name?: unknown; text?: unknown }) {
  const merged = mergeStores(current, incoming);
  const backup = `social/backup/${taipeiDate()}.json`;
  if ((await readPrivate(backup)) === null) await writePrivate(backup, JSON.stringify(current));
  if (raw && typeof raw.text === "string" && raw.text.length <= 2_000_000) {
    const name = String(raw.name ?? "import.csv").replace(/[^\p{L}\p{N}._-]/gu, "_").slice(-80);
    await writePrivate(`social/raw/${Date.now()}-${name}`, raw.text, "text/csv; charset=utf-8");
  }
  await writePrivate(STORE, JSON.stringify(merged));
  return merged;
}
