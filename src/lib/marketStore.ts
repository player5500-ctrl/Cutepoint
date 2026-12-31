// AI 市調室的私有儲存：沿用 private store（JSON）。每個專案一個檔，另有一份清單檔。
import { createHash } from "node:crypto";
import { DEFAULT_THRESHOLDS, findPilot, PILOT, pilotDiff, pilotProject, toRow, type CostLog, type IndexRow, type Project } from "@/lib/market";
import { generatePersonas, type Persona } from "@/lib/personas";
import { readPrivate, writePrivate } from "@/lib/privateStore";
import { taipeiDate } from "@/lib/socialAnalytics";
import { takeLock } from "@/lib/syncLock";
import type { Advice } from "@/lib/marketVerify";

// 預覽版用自己的檔案，不碰正式資料
export const DIR = process.env.VERCEL_ENV === "preview" ? "market/preview" : "market";
export const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

export interface Settings { thresholds: [number, number, number]; paid: boolean; daily: number; monthly: number }
export interface MarketIndex {
  rows: IndexRow[]; settings: Settings; costs: CostLog[]; advice: Advice[];
  log: { at: string; what: string }[];
  imports: { at: string; sha: string; name: string; personas: number; pilots: number; diffs: string[] }[];
}
const blank = (): MarketIndex => ({ rows: [], settings: { thresholds: DEFAULT_THRESHOLDS, paid: false, daily: 0, monthly: 0 }, costs: [], advice: [], log: [], imports: [] });

export async function loadIndex(): Promise<MarketIndex | null> {
  const t = await readPrivate(`${DIR}/index.json`);
  return t ? { ...blank(), ...JSON.parse(t) } : null;
}
// 每天第一次寫入前備份清單
export async function saveIndex(x: MarketIndex, what?: string) {
  if (what) x.log = [{ at: new Date().toISOString(), what: what.slice(0, 200) }, ...x.log].slice(0, 500);
  const backup = `${DIR}/backup/index-${taipeiDate()}.json`;
  if ((await readPrivate(backup)) === null) { const old = await readPrivate(`${DIR}/index.json`); if (old !== null) await writePrivate(backup, old); }
  await writePrivate(`${DIR}/index.json`, JSON.stringify(x));
}

const ID = /^[a-z0-9-]{5,60}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
export async function loadProject(id: string): Promise<Project | null> {
  if (!isId(id)) return null;
  const t = await readPrivate(`${DIR}/projects/${id}.json`);
  return t ? JSON.parse(t) : null;
}
/** 先寫專案、再更新清單（呼叫前要先取得鎖） */
export async function saveProject(p: Project, index: MarketIndex, what: string) {
  p.updatedAt = new Date().toISOString();
  await writePrivate(`${DIR}/projects/${p.id}.json`, JSON.stringify(p));
  const row = toRow(p), i = index.rows.findIndex((r) => r.id === p.id);
  if (i < 0) index.rows.unshift(row); else index.rows[i] = row;
  await saveIndex(index, what);
}

export interface PersonaFile { version: string; source: string; at: string; personas: Persona[] }
export async function loadPersonas(): Promise<PersonaFile> {
  const t = await readPrivate(`${DIR}/personas.json`);
  if (t) return JSON.parse(t);
  const personas = generatePersonas();
  return { version: `合成-${sha(JSON.stringify(personas)).slice(0, 8)}`, source: "依規格配額產生的合成資料", at: new Date().toISOString(), personas };
}
export async function savePersonas(f: PersonaFile) {
  const old = await readPrivate(`${DIR}/personas.json`);
  if (old !== null) await writePrivate(`${DIR}/personas-${JSON.parse(old).version}.json`, old); // 舊版保留，可回復
  await writePrivate(`${DIR}/personas.json`, JSON.stringify(f));
}

/** 取得鎖後才執行，避免兩個分頁同時寫入互相覆蓋 */
export async function locked<T>(fn: (index: MarketIndex) => Promise<T>): Promise<T> {
  let release = await takeLock("market");
  for (let i = 0; !release && i < 10; i++) { await new Promise((r) => setTimeout(r, 400)); release = await takeLock("market"); }
  if (!release) throw new Busy();
  try { return await fn(await ensureIndex()); } finally { await release(); }
}
export class Busy extends Error { constructor() { super("另一個操作正在進行中，請稍候再試"); } }

/** 第一次使用：存下合成人物並建立五筆歷史盲測紀錄。固定編號，重複執行不會多出資料 */
async function ensureIndex(): Promise<MarketIndex> {
  const old = await loadIndex();
  if (old) return old;
  const index = blank();
  if ((await readPrivate(`${DIR}/personas.json`)) === null) await savePersonas(await loadPersonas());
  await addPilots(index, PILOT.map(([ep, , title, score]) => ({ ep, title, score })), "使用者提供的摘要");
  await saveIndex(index, "建立 AI 市調室：1,000 位合成人物、5 筆歷史盲測紀錄");
  return index;
}
/** 建立或以 Excel 原始資料補正歷史盲測。已經改過版本或加入追蹤的不動 */
export async function addPilots(index: MarketIndex, items: { ep: string; title: string; score: number }[], source: string) {
  let n = 0;
  for (const x of items) {
    const known = PILOT.find((p) => p[0] === x.ep);
    const title = x.title || (known?.[2] ?? "");
    const old = await loadProject(`pilot-${x.ep}`);
    if (old && (old.versions.length > 1 || old.track || (old.versions[0].results[0].score === x.score && old.name.endsWith(title)))) continue;
    const p = pilotProject(x.ep, title, x.score, old?.createdAt ?? new Date().toISOString(), source);
    if (known) p.name = p.name.replace(`${x.ep} `, `${x.ep} ${title.includes(known[1]) ? "" : `${known[1]} `}`);
    await writePrivate(`${DIR}/projects/${p.id}.json`, JSON.stringify(p));
    index.rows = [...index.rows.filter((r) => r.id !== p.id), toRow(p)];
    n++;
  }
  return n;
}
export { findPilot, pilotDiff };
