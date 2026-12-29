// 跨平台作品對照：同一集在 FB／IG／YouTube 共用一個內部作品 ID。只記對應關係，不合併任何平台的數字。純函式。
import type { Category } from "./socialAnalytics.ts";

export interface WorkStore {
  names: Record<string, string>; // 手動建立的作品名稱
  links: Record<string, string>; // 影片 key → 作品 ID；空字串＝不歸入任何作品
}
export const emptyWorkStore = (): WorkStore => ({ names: {}, links: {} });
export const WORK_ID = /^[\w\u4e00-\u9fff-]{1,60}$/;

export interface WorkItem {
  key: string;
  platform: "FB" | "IG" | "YT";
  title: string;
  category: Category;
  episode: string | null;
  at: string; // 台北 yyyy-mm-dd hh:mm
  url: string;
  metric: string; // 該平台原生數字的顯示文字
}
export interface Work {
  id: string;
  name: string;
  items: (WorkItem & { confirmed: boolean })[];
}

const CODE: Partial<Record<Category, string>> = { 鳥事四起: "bird_drama", 鳥有歪理: "bird_logic" };
/** 比對用名稱：去掉系列名、集數、標籤、網址與符號 */
export const nameKey = (t: string) =>
  t.replace(/https?:\/\/\S+/g, "").replace(/#\S+/g, "").replace(/鳥事四起|鳥有歪理|鳥生涼言|feathered ?chaos/gi, "")
    .replace(/ep[\s._-]*\d{1,3}/gi, "").replace(/第\s*\d{1,3}\s*集/g, "").replace(/(?<![A-Za-z])B\d{1,3}(?!\d)/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "").toLowerCase().slice(0, 40);
const sameName = (a: string, b: string) => {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 5 && (l.includes(s) || (s.length >= 8 && l.startsWith(s.slice(0, 8))));
};

/** 人工指定優先 → 集數 → 作品名稱（只有一個候選才配）；其餘列「待配對」 */
export function matchWorks(items: WorkItem[], store: WorkStore): { works: Work[]; loose: WorkItem[] } {
  const works = new Map<string, Work>();
  const put = (id: string, x: WorkItem, confirmed: boolean) => {
    const w = works.get(id) ?? { id, name: "", items: [] };
    w.items.push({ ...x, confirmed });
    works.set(id, w);
  };
  const rest: WorkItem[] = [];
  for (const x of items) {
    const manual = store.links[x.key];
    if (manual === "") continue;
    const code = CODE[x.category];
    if (manual) put(manual, x, true);
    else if (code && x.episode) put(`${code}-${x.episode}`, x, false);
    else if (code) rest.push(x);
  }
  const loose: WorkItem[] = [];
  const open: WorkItem[] = [];
  for (const x of rest) {
    const k = nameKey(x.title);
    const hit = [...works.values()].filter((w) => w.items.some((i) => i.category === x.category && sameName(nameKey(i.title), k)));
    if (hit.length === 1) put(hit[0].id, x, false);
    else open.push(x);
  }
  // 都沒有集數、但跨平台同名：以名稱建立建議
  const used = new Set<string>();
  for (const x of open) {
    if (used.has(x.key)) continue;
    const k = nameKey(x.title);
    const group = open.filter((y) => !used.has(y.key) && y.category === x.category && (y.key === x.key || sameName(nameKey(y.title), k)));
    const id = `${CODE[x.category]}-${group.map((y) => nameKey(y.title)).sort((a, b) => a.length - b.length || a.localeCompare(b))[0].slice(0, 12)}`;
    if (new Set(group.map((y) => y.platform)).size > 1 && WORK_ID.test(id)) group.forEach((y) => { used.add(y.key); put(id, y, false); });
    else loose.push(x);
  }
  for (const w of works.values()) {
    const first = w.items[0];
    // 顯示名稱：最短的作品名，去掉系列名、集數與標籤
    const label = w.items.map((i) => i.title.replace(/https?:\/\/\S+|#\S+|[《〈【「]?(鳥事四起|鳥有歪理|鳥生涼言)[》〉】」]?|(?<![A-Za-z])(ep[\s._-]*|B)\d{1,3}/gi, " ").replace(/^[\s｜|:：\-—]+/, "").replace(/\s+/g, " ").trim()).filter(Boolean).sort((a, b) => a.length - b.length)[0];
    const ep = w.items.find((i) => i.episode)?.episode;
    w.name = store.names[w.id] || `${first.category} ${ep ?? ""}`.trim() + (label ? `｜${label.slice(0, 24)}` : "");
    w.items.sort((a, b) => a.platform.localeCompare(b.platform) || b.at.localeCompare(a.at));
  }
  const newest = (w: Work) => w.items.map((i) => i.at).sort().at(-1) ?? "";
  return { works: [...works.values()].sort((a, b) => newest(b).localeCompare(newest(a))), loose };
}

/** 套用人工對照：null＝恢復自動建議、""＝不歸入、其他＝作品 ID。格式不符就丟錯 */
export function setLinks(store: WorkStore, links: Record<string, unknown>, name?: { id: string; text: string }): WorkStore {
  const next: WorkStore = { names: { ...store.names }, links: { ...store.links } };
  const entries = Object.entries(links);
  if (entries.length > 50) throw new Error("一次最多修改 50 筆");
  for (const [k, v] of entries) {
    if (!k || k.length > 300 || k === "__proto__") throw new Error("影片代號不正確");
    if (v === null) delete next.links[k];
    else if (v === "" || (typeof v === "string" && WORK_ID.test(v))) next.links[k] = v;
    else throw new Error("作品 ID 不正確");
  }
  if (name) {
    if (!WORK_ID.test(name.id) || !name.text.trim()) throw new Error("請填寫作品名稱");
    next.names[name.id] = name.text.trim().slice(0, 60);
  }
  const alive = new Set(Object.values(next.links));
  for (const id of Object.keys(next.names)) if (!alive.has(id)) delete next.names[id];
  return next;
}
