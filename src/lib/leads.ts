// 社群商機：留言分類、商機歸戶、同步合併與統計。純函式（不連網、不用付費 AI），檢查：scripts/check-leads.mjs
import { taipeiDay, type Platform } from "./reels.ts";

export const LEAD_CATEGORIES = ["價格詢問", "客製化需求", "購買意願", "交期詢問", "一般互動", "待確認"] as const;
export type LeadCategory = (typeof LEAD_CATEGORIES)[number];
export const COMMERCIAL: readonly LeadCategory[] = ["價格詢問", "客製化需求", "購買意願", "交期詢問"];
export const STATUSES = ["待確認", "待回覆", "已回覆", "洽談中", "已成交", "未成交", "非商機"] as const;
export type LeadStatus = (typeof STATUSES)[number];
const CLOSED: readonly LeadStatus[] = ["已成交", "未成交", "非商機"];
// 人工設成這些狀態＝管理者已確認是商機
const CONFIRMED: readonly LeadStatus[] = ["待回覆", "已回覆", "洽談中", "已成交", "未成交"];

export interface Comment {
  id: string; // 平台:留言ID（去重依據）
  platform: Platform | "其他";
  leadId: string;
  postId: string;
  postName: string;
  url: string;
  text: string;
  at: string; // ISO
  author: string; // 平台帳號 ID 的雜湊，只用來歸戶；不存姓名
  replied: boolean | null; // null＝無法可靠判斷
}
export interface Lead {
  status?: LeadStatus; // 人工設定，同步不覆蓋
  category?: LeadCategory;
  note?: string;
  linkedTo?: string; // 另一個商機 id，或 inq:詢價單號
  setAt?: string;
}
export interface SourceState {
  ok: boolean;
  at: string;
  okAt?: string;
  kind?: string;
  message: string;
  rateCount?: number;
  retryAfter?: string;
  hiddenPosts?: HiddenPost[]; // 有留言但讀不到內容的貼文
}
export interface HiddenPost {
  url: string;
  label: string;
}
export interface LeadStore {
  comments: Record<string, Comment>;
  leads: Record<string, Lead>;
  removed: string[]; // 後台刪除過的留言 ID，避免下次同步又抓回來
  sync: Partial<Record<Platform, SourceState>>;
  cursors: Record<string, string>; // 歷史補抓進度；"done"＝補完
}
export const emptyLeadStore = (): LeadStore => ({ comments: {}, leads: {}, removed: [], sync: {}, cursors: {} });

export function classifyComment(text: string): LeadCategory {
  const t = text.toLowerCase().replace(/\s+/g, "");
  if (/多少錢|費用|價格|價錢|報價|價位|怎麼算|怎麼賣|多少[？?]$/.test(t)) return "價格詢問";
  if (/想買|想要買|哪裡買|在哪買|哪裡可以買|怎麼訂|如何訂|如何下單|怎麼下單|怎麼購買|我要訂|我要買|想下單|想訂(?!製)/.test(t)) return "購買意願";
  if (/交期|製作時間|什麼時候(可以|能)?(收到|拿到)|(幾天|多久)(可以|能|才)?(好|到貨|收到|拿到|做好|完成)|要(做)?多久[？?嗎]?/.test(t)) return "交期詢問";
  if (/客製|訂製|訂做/.test(t)) return "客製化需求";
  const asking = /嗎|[？?]|請問|想問|想要|想做|可以|能不能|可不可以|有沒有/.test(t);
  if (/(可以|能不能|可不可以|能)(幫我)?做.{0,8}[嗎？?]|能不能做|可不可以做|可以做成/.test(t)) return "客製化需求";
  if (asking && /公仔|照片|模型/.test(t) && !/抱|看|分享|笑/.test(t)) return "客製化需求";
  if (/請問|想問|詢問|私訊|私你|有賣|有在做|想要/.test(t)) return "待確認";
  return "一般互動";
}

export interface Incoming extends Omit<Comment, "leadId" | "id"> {
  commentId: string;
}
const DAY = 86400_000;

/** 合併一次同步抓到的留言：以「平台＋留言ID」去重；人工設定（leads）一律不動 */
export function mergeComments(store: LeadStore, incoming: Incoming[]): number {
  let added = 0;
  const removed = new Set(store.removed);
  for (const x of [...incoming].sort((a, b) => a.at.localeCompare(b.at))) {
    const { commentId, ...rest } = x;
    const id = `${x.platform}:${commentId}`;
    if (removed.has(id) || !x.text.trim()) continue;
    const old = store.comments[id];
    if (old) {
      store.comments[id] = { ...old, text: rest.text, replied: rest.replied ?? old.replied, url: rest.url || old.url, postName: rest.postName || old.postName };
      continue;
    }
    // FB 貼文與 Reels 兩個來源可能給同一則留言不同 ID
    if (x.author && Object.values(store.comments).some((c) => c.platform === x.platform && c.author === x.author && c.at === x.at && c.text === x.text)) continue;
    // ponytail: 同平台、同帳號、30 天內視為同一個商機；跨平台或超過 30 天要由管理者手動關聯
    const prev = x.author
      ? Object.values(store.comments)
          .filter((c) => c.platform === x.platform && c.author === x.author && Math.abs(Date.parse(x.at) - Date.parse(c.at)) <= 30 * DAY)
          .sort((a, b) => b.at.localeCompare(a.at))[0]
      : undefined;
    let leadId = prev?.leadId ?? id;
    const st = prev && store.leads[leadId]?.status;
    // 已結案後又提出新的商品詢問 → 開新的一筆，才不會被藏在舊案裡
    if (st && CLOSED.includes(st) && COMMERCIAL.includes(classifyComment(x.text))) leadId = id;
    store.comments[id] = { ...rest, id, leadId };
    added++;
  }
  return added;
}

export interface Card {
  id: string;
  comments: Comment[]; // 舊到新
  platform: Comment["platform"];
  firstAt: string;
  lastAt: string;
  category: LeadCategory;
  status: LeadStatus;
  confirmed: boolean;
  commercial: boolean;
  unseen: boolean; // 人工處理後又有新留言
  lead: Lead;
}

export function cards(store: LeadStore): Card[] {
  const groups = new Map<string, Comment[]>();
  for (const c of Object.values(store.comments)) groups.set(c.leadId, [...(groups.get(c.leadId) ?? []), c]);
  return [...groups].map(([id, list]) => {
    list.sort((a, b) => a.at.localeCompare(b.at));
    const lead = store.leads[id] ?? {};
    const cats = list.map((c) => classifyComment(c.text));
    const category = lead.category ?? COMMERCIAL.find((k) => cats.includes(k)) ?? (cats.includes("待確認") ? "待確認" : "一般互動");
    // 只有「問過商品的那則」被回覆了才算已回覆
    const ask = [...list].reverse().find((c) => classifyComment(c.text) !== "一般互動") ?? list[list.length - 1];
    const auto: LeadStatus = category === "一般互動" ? "非商機" : ask.replied ? "已回覆" : category === "待確認" ? "待確認" : "待回覆";
    const status = lead.status ?? auto;
    const commercial = status !== "非商機" && (COMMERCIAL.includes(category) || CONFIRMED.includes(lead.status as LeadStatus));
    const lastAt = list[list.length - 1].at;
    return {
      id, comments: list, platform: list[0].platform, firstAt: list[0].at, lastAt, category, status, lead, commercial,
      confirmed: status !== "非商機" && (CONFIRMED.includes(lead.status as LeadStatus) || (!!lead.category && COMMERCIAL.includes(lead.category))),
      unseen: !!lead.setAt && lastAt > lead.setAt,
    };
  }).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/** 手動關聯過的商機只算一次。關聯指向詢價單時，仍是「一個社群商機」，詢價單另外統計 */
export function opportunities(list: Card[]): Card[] {
  const by = new Map(list.map((c) => [c.id, c]));
  const root = (id: string) => {
    const seen = new Set<string>();
    let cur = id;
    for (;;) {
      seen.add(cur);
      const next = by.get(cur)?.lead.linkedTo;
      if (!next || seen.has(next)) return cur;
      // 多筆指向同一張詢價單 → 合併成一個
      if (!by.has(next)) return next;
      cur = next;
    }
  };
  const groups = new Map<string, Card[]>();
  for (const c of list) groups.set(root(c.id), [...(groups.get(root(c.id)) ?? []), c]);
  const rank: LeadStatus[] = ["已成交", "洽談中", "已回覆", "待回覆", "未成交", "待確認", "非商機"];
  return [...groups.values()].map((g) => {
    const main = [...g].sort((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status))[0];
    return {
      ...main,
      comments: g.flatMap((c) => c.comments),
      firstAt: g.map((c) => c.firstAt).sort()[0],
      commercial: g.some((c) => c.commercial),
      confirmed: g.some((c) => c.confirmed),
    };
  });
}

export const inRange = (iso: string, from: string, to: string) => {
  const d = taipeiDay(iso);
  return d >= from && d <= to;
};

export interface LeadStats {
  fbComments: number;
  igComments: number;
  potential: number;
  confirmed: number;
  waiting: number;
  talking: number;
  won: number;
}
export function stats(all: Card[], from: string, to: string): LeadStats {
  const comments = all.flatMap((c) => c.comments).filter((c) => inRange(c.at, from, to));
  const opp = opportunities(all).filter((c) => inRange(c.firstAt, from, to) && c.commercial);
  return {
    fbComments: comments.filter((c) => c.platform === "FB").length,
    igComments: comments.filter((c) => c.platform === "IG").length,
    potential: opp.length,
    confirmed: opp.filter((c) => c.confirmed).length,
    waiting: opp.filter((c) => c.status === "待回覆").length,
    talking: opp.filter((c) => c.status === "洽談中").length,
    won: opp.filter((c) => c.status === "已成交").length,
  };
}

export interface PostInfo {
  series: string;
  name: string; // 影片／貼文顯示名稱
}
/** 每週改善建議的社群商機段落。unread＝尚未取得留言的平台，不得把它當 0 */
export function leadWeekly(all: Card[], info: (c: Comment) => PostInfo, unread: Platform[], now: Date): { title: string; lines: string[] } {
  const from = taipeiDay(new Date(now.getTime() - 7 * DAY).toISOString());
  const to = taipeiDay(now.toISOString());
  const opp = opportunities(all).filter((c) => c.commercial && inRange(c.firstAt, from, to));
  const sure = opp.filter((c) => c.confirmed);
  const top = (list: Card[], key: (c: Card) => string) => {
    const m = new Map<string, number>();
    for (const c of list) m.set(key(c), (m.get(key(c)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1])[0];
  };
  const few = (n: number) => (n < 3 ? "（樣本不足，僅供參考）" : "");
  const platform = top(sure, (c) => c.platform);
  const series = top(opp, (c) => info(c.comments[0]).series);
  const video = top(opp.filter((c) => c.platform !== "其他"), (c) => info(c.comments[0]).name);
  const need = top(opp.filter((c) => c.category !== "待確認"), (c) => c.category);
  const open = opportunities(all).filter((c) => c.commercial && (c.status === "待回覆" || c.status === "待確認"));
  const lines = [
    ...(unread.length ? [`⚠ ${unread.join("、")} 留言尚未取得，以下不含該平台（不代表沒有留言）。`] : []),
    `較多已確認商機的平台：${platform ? `${platform[0]}（${platform[1]} 筆）${few(sure.length)}` : "本週沒有已確認商機，無法比較。"}`,
    `商品詢問較多的系列：${series ? `${series[0]}（${series[1]} 筆）${few(opp.length)}` : "本週沒有商品詢問。"}`,
    `商業價值較高的影片：${video ? `${video[0]}（${video[1]} 筆詢問）${few(video[1])}；詢問不代表一定成交` : "無法判斷。"}`,
    `本週最常見需求：${need ? `${need[0]}（${need[1]} 筆）${few(opp.length)}` : "資料不足。"}`,
    `尚未回覆／確認的商機：${open.length} 筆`,
    "下週三項建議：",
    open.length ? "(1) 先到原平台回覆「待回覆」留言，回完在後台改成已回覆。" : "(1) 維持每天看一次社群商機，有詢問當天回覆。",
    need?.[0] === "價格詢問" ? "(2) 在貼文說明或置頂留言放價格區間與試算連結。" : need?.[0] === "交期詢問" ? "(2) 在貼文說明寫清楚一般製作天數。" : "(2) 影片結尾加一句「想做自己的公仔，留言告訴我」。",
    series ? `(3) 下週加做一支「${series[0]}」，觀察是否再帶來詢問。` : "(3) 排一支 3D 商品或製作過程影片，測試是否帶來詢問。",
    "以上是社群互動商機，與網站流量、正式詢價單分開計算。",
  ];
  return { title: "8. 社群商機（近 7 天）", lines };
}
