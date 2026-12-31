// AI 市調室：1,000 位虛擬消費者（純函式）。全部是合成資料，不含任何真實客戶資訊。
// 同一個種子永遠產生同一批人；分布是依使用者指定的配額，不代表台灣實際人口。
export const AGE_QUOTA = [["18～24歲", 18, 24, 120], ["25～34歲", 25, 34, 220], ["35～44歲", 35, 44, 250], ["45～54歲", 45, 54, 220], ["55～64歲", 55, 64, 140], ["65歲以上", 65, 79, 50]] as const;
export const TYPE_QUOTA = [["感性療癒型", 150], ["理性分析型", 120], ["價格敏感型", 150], ["衝動購物型", 80], ["品質要求型", 100], ["送禮需求型", 100], ["收藏愛好型", 80], ["社群跟風型", 70], ["高度懷疑型", 80], ["低消費意願型", 70]] as const;
export type PersonaType = (typeof TYPE_QUOTA)[number][0];
export const PERSONA_SEED = 20261231;

export interface Persona {
  id: string; name: string; age: number; gender: string; city: string; job: string;
  income: number; // 月收入 NT$
  budget: number; // 單次非必要消費預算 NT$
  family: string; kids: boolean; pet: string; petYears: number; type: PersonaType;
  interests: string[]; priceSense: "低" | "中" | "高"; shopping: string; platforms: string[];
  motive: string; barrier: string; aiAccept: "低" | "中" | "高"; loyalty: "低" | "中" | "高";
  humor: string; shorts: string;
}
/** 欄位中文名稱：畫面、匯出與 Excel 匯入共用。後面是可辨識的其他寫法 */
export const FIELDS: [keyof Persona, string, string[]][] = [
  ["id", "編號", ["唯一編號", "固定唯一編號", "人物編號", "id", "persona_id"]], ["name", "虛擬姓名", ["姓名", "名稱"]], ["age", "年齡", []], ["gender", "性別", []],
  ["city", "居住地", ["地區", "縣市", "居住地區"]], ["job", "職業", []], ["income", "收入", ["月收入", "每月收入"]], ["budget", "消費預算", ["單次預算", "預算", "可支配預算"]],
  ["family", "家庭背景", ["家庭狀況", "婚姻狀況"]], ["kids", "是否有子女", ["有無子女", "子女"]], ["pet", "寵物類型", ["寵物", "飼養寵物"]], ["petYears", "飼養年資", ["養寵年資"]],
  ["type", "消費人格", ["人格", "消費者類型", "人格類型"]], ["interests", "興趣", []], ["priceSense", "價格敏感度", []], ["shopping", "網購習慣", []],
  ["platforms", "常用社群平台", ["社群平台", "常用平台"]], ["motive", "購買動機", []], ["barrier", "購買阻力", []], ["aiAccept", "AI接受程度", ["AI接受度"]],
  ["loyalty", "品牌忠誠度", []], ["humor", "幽默偏好", []], ["shorts", "短影音觀看習慣", ["短影音習慣"]],
];

/** 字串 → 0～1 的固定亂數（同一輸入永遠相同） */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = "陳林黃張李王吳劉蔡楊許鄭謝郭洪曾邱廖賴周".split("");
const GIVEN = "安柏晴宇恩彤語睿芯翔若涵品妍承皓雅筑思妤冠廷怡君志明淑芬子軒詩涵".split("");
const CITIES = ["新北市", "臺中市", "高雄市", "臺北市", "桃園市", "臺南市", "彰化縣", "新竹市", "屏東縣", "苗栗縣", "嘉義市", "宜蘭縣", "花蓮縣", "基隆市"];

/** 產生一個人物。亂數的取用順序固定，同一個種子才會重現同一批人 */
function build(r: () => number, id: string, age: number, type: PersonaType): Persona {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const some = <T,>(a: readonly T[], n: number) => [...a].map((x) => [r(), x] as const).sort((x, y) => x[0] - y[0]).slice(0, n).map((x) => x[1]);
  const job = age <= 22 ? pick(["學生", "學生", "門市人員", "餐飲服務"]) : age >= 65 ? pick(["退休", "退休", "家庭主婦／主夫", "自營商"]) : pick(["行政人員", "工程師", "業務", "教師", "護理師", "設計師", "門市人員", "作業員", "公務員", "自營商", "行銷企劃", "家庭主婦／主夫", "會計", "餐飲服務", "司機"]);
  const pay: Record<string, [number, number]> = { 學生: [6, 18], 退休: [18, 45], "家庭主婦／主夫": [10, 35], 工程師: [50, 110], 業務: [38, 95], 自營商: [35, 120], 公務員: [42, 80], 教師: [45, 85], 護理師: [45, 75] };
  const [lo, hi] = pay[job] ?? [30, 60];
  const income = Math.round(lo + r() * (hi - lo)) * 1000;
  const kids = age >= 28 && r() < Math.min(0.15 + (age - 28) * 0.03, 0.75);
  const pet = r() < 0.09 ? "鳥" : r() < 0.2 ? "貓" : r() < 0.22 ? "狗" : r() < 0.05 ? "其他" : "無";
  const thrift = type === "低消費意願型" ? 0.45 : type === "價格敏感型" ? 0.7 : type === "收藏愛好型" || type === "品質要求型" ? 1.4 : 1;
  return {
    id,
    name: pick(SURNAMES) + pick(GIVEN) + pick(GIVEN),
    age, gender: r() < 0.51 ? "女" : "男", city: pick(CITIES), job, income,
    budget: Math.max(100, Math.round((income * (0.02 + r() * 0.04) * thrift) / 50) * 50),
    family: kids ? pick(["與配偶子女同住", "與子女同住", "三代同堂"]) : age < 30 ? pick(["與父母同住", "獨居", "與室友同住"]) : pick(["獨居", "與伴侶同住", "與父母同住"]),
    kids, pet, petYears: pet === "無" ? 0 : 1 + Math.floor(r() * Math.min(12, age - 16)), type,
    interests: some(["旅遊", "美食", "手作", "動漫公仔", "影劇", "運動", "音樂", "水晶塔羅", "居家布置", "3C", "閱讀", "攝影", "寵物", "遊戲"], 3),
    priceSense: type === "價格敏感型" || type === "低消費意願型" ? "高" : type === "衝動購物型" || type === "收藏愛好型" ? pick(["低", "中"]) : pick(["低", "中", "中", "高"]),
    shopping: pick(["每週網購", "每月數次", "有需要才買", "多在實體店買"]),
    platforms: age < 35 ? some(["Instagram", "YouTube", "Threads", "TikTok", "Facebook"], 3) : age < 55 ? some(["Facebook", "YouTube", "Instagram", "LINE"], 3) : some(["Facebook", "LINE", "YouTube"], 2),
    motive: type === "送禮需求型" ? "送禮" : type === "收藏愛好型" ? "收藏" : type === "感性療癒型" ? "療癒自己" : type === "社群跟風型" ? "跟流行" : pick(["實用需求", "犒賞自己", "紀念", "送禮"]),
    barrier: type === "價格敏感型" ? "價格太高" : type === "高度懷疑型" ? pick(["怕被騙", "擔心跟照片不像"]) : type === "品質要求型" ? "擔心品質" : type === "低消費意願型" ? "沒有需求" : pick(["價格太高", "擔心跟照片不像", "交期太久", "沒地方放", "擔心品質"]),
    aiAccept: age < 45 ? pick(["中", "高", "高", "低"]) : pick(["低", "中", "中", "高"]),
    loyalty: pick(["低", "中", "中", "高"]),
    humor: pick(["諧音冷笑話", "無厘頭", "生活共鳴", "諷刺毒舌", "溫馨可愛", "不愛搞笑"]),
    shorts: age < 45 ? pick(["每天滑超過1小時", "每天滑一下", "每天滑超過1小時", "偶爾看"]) : pick(["每天滑一下", "偶爾看", "幾乎不看"]),
  };
}

export function generatePersonas(seed = PERSONA_SEED): Persona[] {
  const r = rng(seed);
  const shuffle = <T,>(a: T[]) => {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const ages = shuffle(AGE_QUOTA.flatMap(([, lo, hi, n]) => Array.from({ length: n }, () => lo + Math.floor(r() * (hi - lo + 1)))));
  const types = shuffle(TYPE_QUOTA.flatMap(([t, n]) => Array.from({ length: n }, () => t as PersonaType)));
  return ages.map((age, i) => build(r, `VC-${String(i + 1).padStart(4, "0")}`, age, types[i]));
}

// ---------- 受眾群組 ----------
const has = (p: Persona, x: string) => p.interests.includes(x);
export const SEGMENTS: [string, (p: Persona) => boolean][] = [
  ["一般台灣消費者", () => true],
  ["寵物飼主", (p) => p.pet !== "無"],
  ["養鳥族群", (p) => /鳥|鸚鵡/.test(p.pet)],
  ["非寵物飼主", (p) => p.pet === "無"],
  ["客製化商品消費者", (p) => ["紀念", "收藏", "送禮", "療癒自己"].includes(p.motive) && p.shopping !== "多在實體店買"],
  ["送禮需求族群", (p) => p.type === "送禮需求型" || p.motive === "送禮"],
  ["收藏族群", (p) => p.type === "收藏愛好型" || p.motive === "收藏" || has(p, "動漫公仔")],
  ["小資族", (p) => p.income >= 20000 && p.income <= 45000 && p.job !== "退休"],
  ["中高消費能力族群", (p) => p.income >= 70000],
  ["水晶塔羅興趣族群", (p) => has(p, "水晶塔羅")],
  ["短影音娛樂觀眾", (p) => p.shorts.startsWith("每天")],
];
export const GENERAL = SEGMENTS[0][0];
export type Match = "any" | "all";
export const MATCH_LABEL: Record<Match, string> = { any: "符合任一項", all: "符合全部" };
/** 受眾比對：表單預覽、一般市調、精準市調、報告都用這一個函式。沒有指定條件＝全部 */
export const inSegments = (all: Persona[], names: string[], match: Match = "any") => {
  const tests = SEGMENTS.filter(([n]) => names.includes(n)).map((x) => x[1]);
  return tests.length ? all.filter((p) => (match === "all" ? tests.every((f) => f(p)) : tests.some((f) => f(p)))) : all;
};
export const segmentCounts = (all: Persona[]) => Object.fromEntries(SEGMENTS.map(([n, f]) => [n, all.filter(f).length]));

/** 依內容推薦族群（關鍵字規則） */
export function suggestSegments(text: string, mode: string): string[] {
  const out: string[] = [];
  if (/鸚鵡|鳥/.test(text)) out.push("養鳥族群");
  if (/寵物|毛孩|貓|狗/.test(text)) out.push("寵物飼主");
  if (/塔羅|水晶|占卜|運勢/.test(text)) out.push("水晶塔羅興趣族群");
  if (/禮物|送禮|生日|情人節|母親節|聖誕/.test(text)) out.push("送禮需求族群");
  if (/收藏|限量|公仔/.test(text)) out.push("收藏族群");
  if (/客製|訂製|紀念/.test(text)) out.push("客製化商品消費者");
  if (mode === "video") out.push("短影音娛樂觀眾");
  return out.length ? out.slice(0, 3) : [GENERAL];
}

// ---------- 精準市調：擴充人物（不存檔、不寫回原庫；同樣的原庫＋條件＋生成器版本可以重建出同一批人） ----------
export const GENERATOR = "G1";
export const PRECISE_SIZE = 1000;
const JOB_PAY: Record<string, [number, number]> = { 學生: [6, 18], 退休: [18, 45], "家庭主婦／主夫": [10, 35], 工程師: [50, 110], 業務: [38, 95], 自營商: [35, 120], 公務員: [42, 80], 教師: [45, 85], 護理師: [45, 75] };
const payOf = (job: string) => JOB_PAY[job] ?? [30, 60];
const thriftOf = (t: PersonaType) => (t === "低消費意願型" ? 0.45 : t === "價格敏感型" ? 0.7 : t === "收藏愛好型" || t === "品質要求型" ? 1.4 : 1);
type Rand = () => number;
const one = <T,>(a: readonly T[], r: Rand) => a[Math.floor(r() * a.length)];
const rebudget = (p: Persona, r: Rand) => { p.budget = Math.max(100, Math.round((p.income * (0.02 + r() * 0.04) * thriftOf(p.type)) / 50) * 50); };
const setIncome = (p: Persona, r: Rand, lo: number, hi: number, jobs: string[]) => {
  if (p.income >= lo && p.income <= hi) return;
  // 先換成薪資範圍對得上的職業，再在重疊的範圍內取收入，預算跟著重算
  if (payOf(p.job)[1] * 1000 < lo || payOf(p.job)[0] * 1000 > hi || p.job === "退休" || p.job === "學生") p.job = one(jobs, r);
  const [a, b] = payOf(p.job), from = Math.max(lo, a * 1000), to = Math.min(hi, b * 1000);
  p.income = Math.round((from + r() * (to - from)) / 1000) * 1000;
  rebudget(p, r);
};
/** 讓人物符合某個受眾條件，同時維持欄位之間合理。做不到的（例如同時要養鳥又不養寵物）會在驗證時被剔除 */
const FORCE: Record<string, (p: Persona, r: Rand) => void> = {
  寵物飼主: (p, r) => { if (p.pet === "無") { p.pet = one(["鳥", "貓", "貓", "狗", "其他"], r); p.petYears = 1 + Math.floor(r() * Math.min(12, p.age - 16)); } },
  養鳥族群: (p, r) => { if (!/鳥|鸚鵡/.test(p.pet)) { if (p.pet === "無") p.petYears = 1 + Math.floor(r() * Math.min(12, p.age - 16)); p.pet = "鳥"; } },
  非寵物飼主: (p) => { p.pet = "無"; p.petYears = 0; },
  客製化商品消費者: (p, r) => { if (!["紀念", "收藏", "送禮", "療癒自己"].includes(p.motive)) p.motive = one(["紀念", "送禮", "療癒自己"], r); if (p.shopping === "多在實體店買") p.shopping = one(["每週網購", "每月數次", "有需要才買"], r); },
  送禮需求族群: (p) => { if (p.type !== "送禮需求型") p.motive = "送禮"; },
  收藏族群: (p) => { if (p.type !== "收藏愛好型" && p.motive !== "收藏" && !p.interests.includes("動漫公仔")) p.interests = [...p.interests.slice(0, -1), "動漫公仔"]; },
  小資族: (p, r) => setIncome(p, r, 20000, 45000, ["行政人員", "門市人員", "作業員", "餐飲服務", "會計", "司機"]),
  中高消費能力族群: (p, r) => setIncome(p, r, 70000, 120000, ["工程師", "業務", "自營商", "公務員", "教師", "護理師"]),
  水晶塔羅興趣族群: (p) => { if (!p.interests.includes("水晶塔羅")) p.interests = [...p.interests.slice(0, -1), "水晶塔羅"]; },
  短影音娛樂觀眾: (p, r) => { if (!p.shorts.startsWith("每天")) p.shorts = one(["每天滑超過1小時", "每天滑一下"], r); },
};
/** 欄位彼此合不合理：年資不超過年齡、收入落在職業範圍、預算跟收入相稱、年齡與職業不矛盾 */
export function plausible(p: Persona): boolean {
  const [lo, hi] = payOf(p.job);
  return p.age >= 18 && p.age <= 79 && (p.pet === "無" ? p.petYears === 0 : p.petYears >= 1 && p.petYears <= Math.max(1, p.age - 16)) && p.income >= lo * 1000 && p.income <= hi * 1000
    && p.budget >= 100 && p.budget <= Math.max(100, p.income * 0.06 * 1.4 + 50) && !(p.job === "學生" && p.age > 30) && !(p.job === "退休" && p.age < 55) && !(p.income >= 70000 && p.age < 25) && new Set(p.interests).size === p.interests.length;
}
/** 只有識別欄（編號、姓名）不同的人算重複 */
export const personaKey = (p: Persona) => JSON.stringify({ ...p, id: "", name: "" });

export interface Expanded { people: Persona[]; base: number; extra: number; missing: number; reason: string; seed: number; tried: number }
/** 先保留原庫符合的人，再用固定種子分批生成符合條件的新人物，補到 need 位。湊不滿就照實回報缺口與原因，不放寬條件 */
export function expandPersonas(all: Persona[], names: string[], match: Match, need = PRECISE_SIZE, batch = 500, maxBatches = 40): Expanded {
  const targets = SEGMENTS.filter(([n]) => n !== GENERAL && names.includes(n));
  if (targets.length < 2) match = "any"; // 一個受眾時「任一項／全部」是同一件事，種子要一樣
  const seed = Math.floor(hash01(`${PERSONA_SEED}|${GENERATOR}|${match}|${targets.map((t) => t[0]).join("+")}`) * 2 ** 31);
  if (!targets.length) return { people: [], base: 0, extra: 0, missing: need, reason: "精準市調需要先指定目標受眾", seed, tried: 0 };
  const fits = (p: Persona) => (match === "all" ? targets.every((t) => t[1](p)) : targets.some((t) => t[1](p)));
  const people = sample(all.filter(fits), need), base = people.length; // 原庫符合的超過名額時，用固定排序抽取
  const seen = new Set(all.map(personaKey)), ids = new Set(all.map((p) => p.id));
  const r = rng(seed), ages = AGE_QUOTA.flatMap(([, lo, hi, n]) => Array.from({ length: n / 10 }, () => [lo, hi] as const)), types = TYPE_QUOTA.flatMap(([t, n]) => Array.from({ length: n / 10 }, () => t as PersonaType));
  let tried = 0;
  for (let b = 0; b < maxBatches && people.length < need; b++) {
    for (let i = 0; i < batch && people.length < need; i++, tried++) {
      const [lo, hi] = one(ages, r), id = `PX-${seed.toString(36)}-${String(tried + 1).padStart(5, "0")}`;
      const p = build(r, id, lo + Math.floor(r() * (hi - lo + 1)), one(types, r));
      // 符合任一：輪流以其中一個條件為主，讓擴充人物不會全擠在同一種；符合全部：每個條件都套用
      for (const t of match === "all" ? targets : [targets[tried % targets.length]]) FORCE[t[0]]?.(p, r);
      const key = personaKey(p);
      if (!fits(p) || !plausible(p) || seen.has(key) || ids.has(p.id)) continue;
      seen.add(key); ids.add(p.id); people.push(p);
    }
    if (b === 1 && people.length === base) break; // 兩批都生不出來：條件互相矛盾，或生成器做不到
  }
  const missing = need - people.length;
  return { people, base, extra: people.length - base, missing, seed, tried, reason: !missing ? "" : people.length === base ? "條件互相矛盾，或目前的生成器做不出同時符合這些條件的人物" : `已嘗試 ${tried} 位候選人，仍不足` };
}

/** 嚴格型：毒舌審查專用 */
export const isStrict = (p: Persona) => ["高度懷疑型", "低消費意願型", "理性分析型", "價格敏感型", "品質要求型"].includes(p.type);

/** 固定分層抽樣：依人格、年齡排序後等距抽取。同一批人＋同一人數永遠抽到同樣的人 */
export function sample(pool: Persona[], n: number): Persona[] {
  if (pool.length <= n) return pool;
  const order = TYPE_QUOTA.map((x) => x[0] as string);
  const sorted = [...pool].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.age - b.age || a.id.localeCompare(b.id));
  return Array.from({ length: n }, (_, i) => sorted[Math.floor(((i + 0.5) * pool.length) / n)]);
}

export const ageBand = (age: number) => AGE_QUOTA.find(([, lo, hi]) => age >= lo && (age <= hi || lo === 65))?.[0] ?? "未滿18歲";
/** 與指定配額的差異；空陣列＝完全符合 */
export function quotaDiff(all: Persona[]): string[] {
  const out: string[] = [];
  if (all.length !== 1000) out.push(`總人數 ${all.length}（規格 1000）`);
  for (const [label, , , n] of AGE_QUOTA) { const c = all.filter((p) => ageBand(p.age) === label).length; if (c !== n) out.push(`${label} ${c} 人（規格 ${n}）`); }
  for (const [label, n] of TYPE_QUOTA) { const c = all.filter((p) => p.type === label).length; if (c !== n) out.push(`${label} ${c} 人（規格 ${n}）`); }
  return out;
}

// ---------- Excel 匯入 ----------
const norm = (s: string) => s.replace(/[\s（(].*$/, "").replace(/[_\s]/g, "").toLowerCase();
export const fieldOf = (header: string) => FIELDS.find(([k, label, alias]) => [k, label, ...alias].some((x) => norm(x) === norm(header)))?.[0];
export const isPersonal = (header: string) => /電話|手機|信箱|e-?mail|地址|身分證|line ?id|真實姓名/i.test(header);
const level = (v: string) => (/高|[45]/.test(v) ? "高" : /低|[12]/.test(v) ? "低" : "中") as "低" | "中" | "高";
const money = (v: string) => { const n = Number(/[\d,.]+/.exec(v)?.[0].replace(/,/g, "") ?? NaN); return Number.isFinite(n) ? Math.round(/萬/.test(v) ? n * 10000 : n) : 0; };

/** 工作表 → 人物。看不懂的列會列入 errors，不會猜值 */
export function parsePersonas(rows: string[][]): { personas: Persona[]; errors: string[]; missing: string[]; ignored: string[] } | null {
  const h = rows.slice(0, 10).findIndex((r) => { const f = r.map(fieldOf); return f.includes("age") && f.includes("type"); });
  if (h < 0) return null;
  const cols = rows[h].map((c) => (isPersonal(c) ? undefined : fieldOf(c)));
  const personas: Persona[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  rows.slice(h + 1).forEach((r, i) => {
    if (!r.some((c) => c.trim())) return;
    const get = (k: keyof Persona) => { const c = cols.indexOf(k); return c < 0 ? "" : (r[c] ?? "").trim().slice(0, 60); };
    const line = `第 ${h + i + 2} 列`;
    const age = Number(/\d+/.exec(get("age"))?.[0]);
    const type = TYPE_QUOTA.find(([t]) => get("type") === t || get("type") === t.replace("型", ""))?.[0];
    const id = get("id") || `XL-${String(i + 1).padStart(4, "0")}`;
    if (!(age >= 18 && age <= 110)) return void errors.push(`${line}：年齡「${get("age")}」不正確`);
    if (!type) return void errors.push(`${line}：消費人格「${get("type")}」不在規格內`);
    if (seen.has(id)) return void errors.push(`${line}：編號 ${id} 重複`);
    seen.add(id);
    const list = (k: keyof Persona) => get(k).split(/[、,，／/;；|]/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
    const pet = get("pet");
    personas.push({
      id, name: get("name") || id, age, gender: get("gender"), city: get("city"), job: get("job"), income: money(get("income")), budget: money(get("budget")),
      family: get("family"), kids: /^(有|是|y|true|1)/i.test(get("kids")), pet: !pet || /^(無|沒有|否|none)/i.test(pet) ? "無" : pet, petYears: Number(/[\d.]+/.exec(get("petYears"))?.[0] ?? 0), type,
      interests: list("interests"), priceSense: level(get("priceSense")), shopping: get("shopping"), platforms: list("platforms"), motive: get("motive"), barrier: get("barrier"),
      aiAccept: level(get("aiAccept")), loyalty: level(get("loyalty")), humor: get("humor"), shorts: get("shorts"),
    });
  });
  return { personas, errors, missing: FIELDS.filter(([k]) => !cols.includes(k)).map((x) => x[1]), ignored: rows[h].filter((c) => c && (isPersonal(c) || !fieldOf(c))) };
}
