"use client";

// 社群商機：FB／IG 留言＋手動詢問。只看不回，回覆請到原平台。
import { useCallback, useEffect, useState } from "react";
import { getAdminKey } from "@/components/AdminGate";
import { cards, emptyLeadStore, inRange, LEAD_CATEGORIES, opportunities, stats, STATUSES, type Card, type Comment, type LeadStore, type PostInfo } from "@/lib/leads";
import { taipeiDay, type Reel } from "@/lib/reels";
import { CATEGORIES, categoryOf, type LatestPost } from "@/lib/socialAnalytics";
import { episodeOf, samePost } from "@/lib/unified";

interface Inquiry {
  id: string;
  createdAt: string;
  productType: string;
  status: string;
}

export function useLeads(active: boolean) {
  const [store, setStore] = useState<LeadStore>(emptyLeadStore);
  const [inquiries, setInquiries] = useState<Inquiry[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (url: string, body?: object) => {
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "x-admin-key": getAdminKey() },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }, []);
  const apply = (j: { store: LeadStore; inquiries: Inquiry[] | null }) => {
    setStore(j.store);
    setInquiries(j.inquiries);
    setLoaded(true);
    setError("");
  };

  useEffect(() => {
    if (!active) return;
    call("/api/admin/leads").then(apply).catch((e) => setError(`社群商機讀取失敗：${e.message}`));
  }, [active, call]);

  const save = (body: object) =>
    call("/api/admin/leads", body).then(apply, (e) => setError(e.message));
  const sync = async () => {
    setBusy(true);
    try {
      const r = await call("/api/admin/leads/sync", {});
      apply(await call("/api/admin/leads"));
      setError(r.errors?.length ? r.errors.join("；") : "");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { store, inquiries, loaded, error, busy, save, sync };
}
export type LeadsApi = ReturnType<typeof useLeads>;

export function postInfo(reels: Reel[]) {
  return (c: Comment): PostInfo => {
    if (c.platform === "其他") return { series: c.postName, name: "手動新增" };
    const r = reels.find((x) => samePost(x, { platform: c.platform, key: `x|id:${c.postId}`, url: c.url } as LatestPost));
    const title = r?.title || c.postName;
    const ep = r ? episodeOf(r) : null;
    const series = categoryOf(title, ep, r?.tags.category);
    return { series, name: `${c.platform} ${ep ?? ""} ${title.slice(0, 24) || "（無文案）"}`.replace(/\s+/g, " ") };
  };
}

/** 尚未成功讀到留言的平台（不得當成 0） */
export const unreadPlatforms = (s: LeadStore) => (["FB", "IG"] as const).filter((p) => !s.sync[p]?.okAt);

const time = (iso?: string) => (iso ? new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "尚無");
const box = "bg-white rounded-3xl border border-brand-border shadow-sm";
const input = "min-h-[40px] rounded-xl border border-gray-300 bg-white px-2 py-1 text-xs font-semibold text-brand-dark";
const btn = "min-h-[40px] px-4 rounded-xl text-xs font-bold bg-white hover:bg-gray-50 border border-gray-300 disabled:opacity-50";
const daysAgo = (n: number) => taipeiDay(new Date(Date.now() - n * 86400_000).toISOString());

type DateKey = "all" | "7" | "30" | "custom";
function useRange(initial: DateKey) {
  const [key, setKey] = useState<DateKey>(initial);
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(daysAgo(0));
  const range: [string, string] = key === "all" ? ["0000", "9999"] : key === "custom" ? [from, to] : [daysAgo(Number(key) - 1), daysAgo(0)];
  const picker = (label: string, all: boolean) => (
    <>
      <select aria-label={label} className={input} value={key} onChange={(e) => setKey(e.target.value as DateKey)}>
        {all && <option value="all">不限日期</option>}
        <option value="7">近 7 天</option>
        <option value="30">近 30 天</option>
        <option value="custom">自訂期間</option>
      </select>
      {key === "custom" && (
        <>
          <input type="date" aria-label={`${label}開始日`} className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" aria-label={`${label}結束日`} className={input} value={to} onChange={(e) => setTo(e.target.value)} />
        </>
      )}
    </>
  );
  return { range, picker };
}

function LeadCard({ c, api, info, others }: { c: Card; api: LeadsApi; info: (c: Comment) => PostInfo; others: { value: string; label: string }[] }) {
  const last = c.comments[c.comments.length - 1];
  const p = info(last);
  const update = (patch: object) => api.save({ action: "update", id: c.id, ...patch });
  return (
    <li className={`${box} p-4 space-y-2 text-xs font-semibold text-brand-dark`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-gray-100 px-2 py-0.5 font-black">{c.platform}</span>
        <span className="text-brand-muted">{time(last.at)}</span>
        {c.unseen && <span className="rounded-lg bg-amber-100 text-amber-800 px-2 py-0.5 font-black">有新留言</span>}
        {c.comments.length > 1 && <span className="text-brand-muted">同一人共 {c.comments.length} 則</span>}
      </div>
      <ul className="space-y-1">
        {c.comments.slice(-5).map((m) => <li key={m.id} className="text-sm font-bold break-words whitespace-pre-wrap">{m.text}</li>)}
      </ul>
      <p className="text-brand-muted break-words">來源：{p.series}｜{p.name}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="商機分類" className={input} value={c.category} onChange={(e) => update({ category: e.target.value })}>
          {LEAD_CATEGORIES.map((x) => <option key={x}>{x}</option>)}
        </select>
        <select aria-label="處理狀態" className={input} value={c.status} onChange={(e) => update({ status: e.target.value })}>
          {STATUSES.map((x) => <option key={x}>{x}</option>)}
        </select>
        {last.url && <a href={last.url} target="_blank" rel="noopener noreferrer" className={`${btn} inline-flex items-center`}>開啟原始貼文 ↗</a>}
      </div>
      <input key={c.lead.note} aria-label="備註" placeholder="備註（離開欄位自動儲存）" maxLength={500} className={`${input} w-full`} defaultValue={c.lead.note ?? ""} onBlur={(e) => e.target.value !== (c.lead.note ?? "") && update({ note: e.target.value })} />
      <details>
        <summary className="cursor-pointer text-brand-muted">更多：關聯詢價／刪除</summary>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <select aria-label="關聯到同一商機" className={`${input} max-w-full`} value={c.lead.linkedTo ?? ""} onChange={(e) => update({ linkedTo: e.target.value })}>
            <option value="">不關聯（獨立商機）</option>
            {others.filter((o) => o.value !== c.id).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <button type="button" className={`${btn} text-rose-700`} onClick={() => window.confirm("刪除後不會再同步回來（原平台的留言不受影響）。確定？") && api.save({ action: "delete", id: c.id })}>
            刪除這筆資料
          </button>
        </div>
      </details>
    </li>
  );
}

const DEFAULT_VIEW = "待處理";

export default function Leads({ api, reels }: { api: LeadsApi; reels: Reel[] }) {
  const { store, inquiries } = api;
  const info = postInfo(reels);
  const all = cards(store);
  const opp = opportunities(all).filter((c) => c.commercial);
  const unread = unreadPlatforms(store);
  const nothing = !api.loaded || (unread.length === 2 && !all.length);
  const today = daysAgo(0);
  const [platform, setPlatform] = useState("全部");
  const [status, setStatus] = useState<string>(DEFAULT_VIEW);
  const [limit, setLimit] = useState(30);
  const list = useRange("all");
  const adv = useRange("30");
  const [draft, setDraft] = useState({ text: "", series: "未分類", date: "" });

  const shown = all.filter(
    (c) =>
      (platform === "全部" || c.platform === platform) &&
      (status === "全部" || (status === DEFAULT_VIEW ? c.status === "待確認" || c.status === "待回覆" || c.unseen : c.status === status)) &&
      c.comments.some((m) => inRange(m.at, ...list.range)),
  );
  const others = [
    ...(inquiries ?? []).slice(0, 50).map((i) => ({ value: `inq:${i.id}`, label: `詢價單 ${i.id} ${taipeiDay(i.createdAt)} ${i.productType}` })),
    ...all.filter((c) => c.commercial).slice(0, 50).map((c) => ({ value: c.id, label: `${c.platform} ${taipeiDay(c.firstAt)} ${c.comments[0].text.slice(0, 14)}` })),
  ];

  const s = stats(all, ...adv.range);
  const na = (v: number, p?: "FB" | "IG") => (nothing || (p && unread.includes(p)) ? "未取得" : String(v));
  const inqInRange = inquiries?.filter((i) => inRange(i.createdAt, ...adv.range));
  const metrics: [string, string][] = [
    ["FB 留言數", na(s.fbComments, "FB")],
    ["IG 留言數", na(s.igComments, "IG")],
    ["潛在商機", na(s.potential)],
    ["已確認商機", na(s.confirmed)],
    ["待回覆商機", na(s.waiting)],
    ["洽談中商機", na(s.talking)],
    ["正式詢價單", inqInRange ? String(inqInRange.length) : "未取得"],
    ["已成交（社群／詢價單）", `${na(s.won)}／${inqInRange ? inqInRange.filter((i) => i.status === "已成交").length : "未取得"}`],
  ];
  const ranged = opp.filter((c) => inRange(c.firstAt, ...adv.range));
  const bySeries = CATEGORIES.map((k) => {
    const hit = ranged.filter((c) => info(c.comments[0]).series === k);
    return { k, n: hit.length, sure: hit.filter((c) => c.confirmed).length };
  });
  const videos = new Map<string, number>();
  for (const c of ranged.filter((c) => c.platform !== "其他")) videos.set(info(c.comments[0]).name, (videos.get(info(c.comments[0]).name) ?? 0) + 1);

  return (
    <div className="space-y-4">
      <div className={`${box} p-5 space-y-2 text-xs font-bold text-brand-dark`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="font-black">自動同步：跟著短影音快照排程執行（每天至少一次，電腦需開機）</p>
            {(["FB", "IG"] as const).map((p) => {
              const x = store.sync[p];
              return (
                <div key={p}>
                  <p className={!x ? "text-brand-muted" : x.ok ? "text-emerald-700" : "text-rose-700"}>
                    {p}：{!x ? "尚未同步" : x.ok ? "✓ 正常" : `⚠ ${x.message}`}｜最後成功 {time(x?.okAt)}
                    {x?.ok && x.message ? `（${x.message}）` : ""}
                  </p>
                  {!!x?.hiddenPosts?.length && (
                    <details className="text-brand-muted">
                      <summary className="cursor-pointer">查看讀不到留言的貼文</summary>
                      <ul className="list-disc pl-5 pt-1 space-y-1 break-words">
                        {x.hiddenPosts.map((h, i) => (
                          <li key={i}>
                            {h.url ? <a href={h.url} target="_blank" rel="noopener noreferrer" className="underline">{h.label}</a> : h.label}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" className={btn} disabled={api.busy} onClick={api.sync}>{api.busy ? "同步中…" : "手動同步"}</button>
        </div>
        {api.error && <p role="alert" className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-800 break-words">{api.error}</p>}
        {Object.values(store.sync).some((x) => x?.kind === "permission" || x?.kind === "token") && (
          <details open className="rounded-xl bg-rose-50 border border-rose-200 p-3">
            <summary className="cursor-pointer">如何重新授權（留言權限）</summary>
            <ol className="list-decimal pl-5 pt-2 space-y-1">
              <li>開啟 Meta「Graph API Explorer」，選原本的應用程式。</li>
              <li>保留原有權限，加上 pages_read_user_content、instagram_manage_comments，按「Generate Access Token」。</li>
              <li>到「存取權杖偵錯工具」把用戶權杖延長為長期權杖。</li>
              <li>用長期權杖查 me/accounts，複製粉專（Page）的 access_token；偵錯確認類型為 Page。</li>
              <li>到 Vercel 更新 META_PAGE_ACCESS_TOKEN 並重新部署。權杖不要貼到聊天或信件。</li>
            </ol>
          </details>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {([
          ["今日新增商機", opp.filter((c) => taipeiDay(c.firstAt) === today).length],
          ["待回覆商機", opp.filter((c) => c.status === "待回覆").length],
          ["洽談中商機", opp.filter((c) => c.status === "洽談中").length],
          ["已成交商機", opp.filter((c) => c.status === "已成交").length],
        ] as const).map(([label, n]) => (
          <div key={label} className={`${box} p-4`}>
            <span className="block text-[11px] font-bold text-brand-muted">{label}</span>
            <span className="block text-2xl font-black text-brand-dark">{na(n)}</span>
          </div>
        ))}
      </div>
      {!nothing && unread.length > 0 && <p className="text-xs font-bold text-amber-700">{unread.join("、")} 留言尚未取得，以上數字不含該平台。</p>}

      <div className="flex flex-wrap gap-2">
        <select aria-label="平台" className={input} value={platform} onChange={(e) => setPlatform(e.target.value)}>
          {["全部", "FB", "IG"].map((x) => <option key={x}>{x}</option>)}
        </select>
        <select aria-label="商機狀態" className={input} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value={DEFAULT_VIEW}>待確認＋待回覆</option>
          <option value="全部">全部狀態</option>
          {STATUSES.map((x) => <option key={x}>{x}</option>)}
        </select>
        {list.picker("日期", true)}
        <span className="self-center text-xs font-bold text-brand-muted">{shown.length} 筆</span>
      </div>

      {shown.length ? (
        <ul className="space-y-3">{shown.slice(0, limit).map((c) => <LeadCard key={c.id} c={c} api={api} info={info} others={others} />)}</ul>
      ) : (
        <p className={`${box} p-5 text-xs font-bold text-brand-muted`}>{nothing ? "還沒讀到任何留言（不代表沒有留言）。請按「手動同步」。" : "目前沒有符合條件的留言。"}</p>
      )}
      {shown.length > limit && <button type="button" className={btn} onClick={() => setLimit(limit + 30)}>顯示更多</button>}

      <details className={box}>
        <summary className="px-5 py-3 text-xs font-extrabold text-brand-dark cursor-pointer">手動新增詢問（LINE 或其他來源）</summary>
        <form
          className="p-4 pt-0 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            api.save({ action: "manual", ...draft }).then(() => setDraft({ text: "", series: "未分類", date: "" }));
          }}
        >
          <textarea required aria-label="詢問內容" placeholder="詢問內容（不用填姓名、電話）" maxLength={1000} className={`${input} w-full`} rows={2} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          <div className="flex flex-wrap gap-2">
            <select aria-label="影片系列" className={input} value={draft.series} onChange={(e) => setDraft({ ...draft, series: e.target.value })}>
              {CATEGORIES.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input type="date" aria-label="詢問日期（不填為今天）" className={input} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
            <button className={btn}>新增</button>
          </div>
        </form>
      </details>

      <details className={box}>
        <summary className="px-5 py-3 text-xs font-extrabold text-brand-dark cursor-pointer">進階分析（期間統計、系列與影片）</summary>
        <div className="p-4 pt-0 space-y-3 text-xs font-semibold text-brand-dark">
          <div className="flex flex-wrap gap-2">{adv.picker("統計期間", false)}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {metrics.map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-gray-50 border border-gray-200 p-3">
                <span className="block text-[11px] text-brand-muted">{k}</span>
                <span className="block text-lg font-black">{v}</span>
              </div>
            ))}
          </div>
          <div>
            <p className="font-black">各系列帶來的商品詢問</p>
            <ul className="list-disc pl-5">{bySeries.map((x) => <li key={x.k}>{x.k}：{na(x.n)}{!nothing && `（已確認 ${x.sure}）`}</li>)}</ul>
          </div>
          <div>
            <p className="font-black">帶來詢問的影片</p>
            {videos.size ? (
              <ol className="list-decimal pl-5">{[...videos].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => <li key={k} className="break-words">{k}：{n} 筆</li>)}</ol>
            ) : (
              <p className="text-brand-muted">本期沒有可指名的影片。</p>
            )}
          </div>
          <p className="text-brand-muted">社群商機與正式詢價單分開計算；留言詢問不代表成交。</p>
        </div>
      </details>
    </div>
  );
}
