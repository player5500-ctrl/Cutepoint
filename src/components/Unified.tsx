"use client";

// 統一成效清單（API＋CSV）、影片系列分析、數據品質、實驗比較
import { useState } from "react";
import type { SocialApi } from "@/components/PostReach";
import { metricText, type MetricKey, type Platform, type ReelStore } from "@/lib/reels";
import { CATEGORIES, type Category, type Period } from "@/lib/socialAnalytics";
import { compare, DIMENSIONS, type Dimension, type Issue, type Row } from "@/lib/unified";

const box = "bg-white rounded-3xl border border-brand-border shadow-sm p-4 sm:p-6 min-w-0 text-xs font-semibold text-brand-dark";
const input = "border border-brand-border rounded-lg px-2 py-1.5 text-xs bg-white min-h-[36px] max-w-full";
const SERIES = CATEGORIES.filter((c) => c !== "未分類");

export type SetCategory = (row: Row, category: string) => void;

// CSV 欄位與 API 欄位對照：[名稱, API 指標, CSV 指標]
const SHOW: [string, MetricKey | null, "views" | "reach" | "likes" | "comments" | "shares" | "viewers" | null][] = [
  ["播放量（API）", "views", null],
  ["瀏覽量（CSV）", null, "views"],
  ["觸及", "reach", "reach"],
  ["瀏覽者（CSV）", null, "viewers"],
  ["按讚", "likes", "likes"],
  ["留言", "comments", "comments"],
  ["分享", "shares", "shares"],
  ["平均觀看秒數", "avgWatchSec", null],
  ["完播率%", "completionRate", null],
  ["新增追蹤", "newFollowers", null],
];

const num = (v: number | undefined) => (v === undefined ? "未提供" : v.toLocaleString());

function Item({ x, setCategory, now }: { x: Row; setCategory: SetCategory; now: Date }) {
  const api = (k: MetricKey) => (x.reel ? metricText(x.reel, "latest", k, now) : "未提供");
  const main = x.reel ? `播放 ${api("views")}` : x.post?.views !== undefined ? `瀏覽 ${num(x.post.views)}` : `瀏覽者／觸及 ${num(x.post?.viewers ?? x.post?.reach)}`;
  return (
    <details className="border-t border-gray-100 py-2">
      <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 truncate">
          <span className="text-[10px] bg-gray-100 rounded px-1 mr-1">{x.platform}</span>
          {x.at.slice(5)} {x.episode ? `${x.episode}｜` : ""}{x.title || "（無文字）"}
          {x.pending && <span className="ml-1 text-[10px] bg-amber-100 text-amber-800 rounded px-1">待確認，未計入</span>}
          {x.reel?.ignored && <span className="ml-1 text-[10px] bg-gray-100 rounded px-1">不追蹤</span>}
        </span>
        <span className="shrink-0 font-black">{main}</span>
      </summary>
      <div className="mt-2 rounded-2xl bg-gray-50 p-3 space-y-2 text-[11px]">
        <p className="break-words">{x.title}</p>
        <p className="text-brand-muted">
          來源：{x.source}{x.byTime && "（依發布時間配對）"}
          {x.reel?.latest && `｜API 擷取 ${new Date(x.reel.latest.at).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })}`}
          {x.post && `｜CSV 資料日期 ${x.post.date}`}
          {x.url && <> ｜<a className="underline" href={x.url} target="_blank" rel="noreferrer">開啟貼文</a></>}
        </p>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
          {SHOW.map(([label, a, c]) => {
            // API 優先；API 沒有值才顯示 CSV 並標示
            const av = a && x.reel ? x.reel.latest?.metrics[a] : undefined;
            const cv = c && x.post ? x.post[c] : undefined;
            const text = av !== null && av !== undefined ? av.toLocaleString() : cv !== undefined ? `${cv.toLocaleString()}（CSV）` : a && x.reel ? api(a) : "未提供";
            return <div key={label} className="flex justify-between gap-2"><dt className="text-brand-muted">{label}</dt><dd>{text}</dd></div>;
          })}
        </dl>
        <label className="flex items-center gap-2">
          分類
          <select className={input} value={x.category} onChange={(e) => setCategory(x, e.target.value)}>
            {CATEGORIES.map((c) => <option key={c} value={c === "未分類" ? "" : c}>{c === "未分類" ? "未分類／自動判斷" : c}</option>)}
          </select>
        </label>
      </div>
    </details>
  );
}

export function UnifiedList({ rows, period, setCategory, now }: { rows: Row[]; period: Period; setCategory: SetCategory; now: Date }) {
  const [platform, setPlatform] = useState<Platform | "">("");
  const [series, setSeries] = useState<Category | "">("");
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(10);
  const list = rows.filter((x) => (!platform || x.platform === platform) && (!series || x.category === series) && (all || (x.at.slice(0, 10) >= period.start && x.at.slice(0, 10) <= period.end)));
  return (
    <div className={box}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <select aria-label="平台" className={input} value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "")}>
          <option value="">全部平台</option><option>FB</option><option>IG</option>
        </select>
        <select aria-label="系列" className={input} value={series} onChange={(e) => setSeries(e.target.value as Category | "")}>
          <option value="">全部系列</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />不限本期</label>
        <span className="ml-auto text-brand-muted">{list.length} 筆</span>
      </div>
      {list.slice(0, limit).map((x) => <Item key={x.key} x={x} setCategory={setCategory} now={now} />)}
      {!list.length && <p className="py-4 text-center text-gray-400">{rows.length ? "這個條件沒有資料，可勾選「不限本期」。" : "尚無資料：到「24H／72H／7天」按「立即同步」。"}</p>}
      {list.length > limit && <button type="button" className={`${input} w-full font-bold`} onClick={() => setLimit(limit + 20)}>顯示更多（剩 {list.length - limit} 筆）</button>}
    </div>
  );
}

export function SeriesPanel({ rows, setCategory, now }: { rows: Row[]; setCategory: SetCategory; now: Date }) {
  const groups: Category[] = [...SERIES, ...(rows.some((x) => x.category === "未分類" && !x.pending) ? (["未分類"] as Category[]) : [])];
  const [tab, setTab] = useState<Category>("鳥事四起");
  const list = rows.filter((x) => x.category === tab && !x.pending && !x.reel?.ignored);
  // 依集數整理：同集 FB／IG 放一起
  const episodes = [...new Set(list.map((x) => x.episode ?? "未標集數"))].sort((a, b) => (a === "未標集數" ? 1 : b === "未標集數" ? -1 : b.localeCompare(a)));
  return (
    <div className={box}>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {groups.map((c) => (
          <button key={c} type="button" aria-pressed={tab === c} onClick={() => setTab(c)} className={`min-h-[40px] px-3 rounded-full font-bold border ${tab === c ? "bg-brand-dark text-white border-brand-dark" : "bg-white text-brand-muted border-brand-border"}`}>
            {c}（{rows.filter((x) => x.category === c && !x.pending && !x.reel?.ignored).length}）
          </button>
        ))}
      </div>
      {episodes.map((ep) => (
        <section key={ep} aria-label={ep} className="pt-2">
          <h4 className="font-black">{ep}</h4>
          {list.filter((x) => (x.episode ?? "未標集數") === ep).map((x) => <Item key={x.key} x={x} setCategory={setCategory} now={now} />)}
        </section>
      ))}
      {!list.length && <p className="py-4 text-center text-gray-400">目前沒有「{tab}」的影片。</p>}
    </div>
  );
}

export function IssueList({ issues }: { issues: Issue[] }) {
  if (!issues.length) return <p className={`${box} text-emerald-700`}>✓ 影片數據沒有需要處理的問題。</p>;
  const icon = { error: "⛔", warn: "⚠️", info: "ℹ️" } as const;
  return (
    <ul className={`${box} space-y-3`}>
      {issues.map((i) => (
        <li key={i.id}>
          <p className="font-black">{icon[i.level]} {i.title}</p>
          <p className="text-brand-muted pl-5">原因：{i.cause}</p>
          <p className="text-brand-muted pl-5">影響：{i.impact}</p>
          <p className="pl-5 break-words">建議：{i.fix}</p>
        </li>
      ))}
    </ul>
  );
}

export function Experiments({ store, social }: { store: ReelStore; social: SocialApi }) {
  const [dim, setDim] = useState<Dimension>("category");
  const reels = Object.values(store.reels);
  const records = Object.values(social.store.episodes);
  return (
    <details className={box}>
      <summary className="cursor-pointer text-sm font-black">短影音實驗比較（展開詳細數據）</summary>
      <div className="mt-3 space-y-4">
        <label className="flex items-center gap-2">比較項目
          <select className={input} value={dim} onChange={(e) => setDim(e.target.value as Dimension)}>
            {DIMENSIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {(["FB", "IG"] as const).map((p) => {
          const { groups, ranked } = compare(reels, p, dim, records);
          return (
            <section key={p} aria-label={`${p} 實驗比較`} className="min-w-0">
              <h4 className="font-black">{p}{!ranked && groups.length > 0 && <span className="text-amber-700 font-semibold">　有組別不足 3 支或只有一組：僅供初步參考，不排名</span>}</h4>
              {!groups.length ? <p className="text-gray-400">還沒有 24H／72H 快照。</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-[11px]">
                    <thead><tr className="text-brand-muted"><th className="text-left">組別</th><th>支數</th>{groups[0].values.map((v) => <th key={v.label} className="text-right pl-2">{v.label}</th>)}<th className="text-right pl-2">製作時間</th></tr></thead>
                    <tbody>
                      {groups.map((g) => (
                        <tr key={g.name} className="border-t border-gray-100">
                          <th scope="row" className="text-left">{g.name}</th>
                          <td className="text-center">{g.n}{g.nonStandard ? <span title="含延遲／僅供參考快照" className="text-amber-700">*</span> : null}</td>
                          {g.values.map((v) => <td key={v.label} className="text-right pl-2">{v.value === null ? "未提供" : v.value.toLocaleString()}</td>)}
                          <td className="text-right pl-2">{g.time || "未填"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
        <p className="text-[11px] text-brand-muted">中位數；* 含延遲或僅供參考的快照。不同長度請一起看平均觀看%。FB 與 IG 定義不同，分開比較。角色、笑點、製作時間可在影片卡片「分類」或「集數紀錄」填。</p>
      </div>
    </details>
  );
}
