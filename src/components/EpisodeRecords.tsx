"use client";

// 鳥事四起專區：每集簡易紀錄、各集成效、A/B 比較
import { useState } from "react";
import type { SocialApi } from "@/components/PostReach";
import {
  GENRES,
  OPENINGS,
  SNAP_WINDOWS,
  TEST_ITEMS,
  extractEpisode,
  perThousandReach,
  recordKey,
  windowSnapshot,
  type EpisodeRecord,
  type LatestPost,
  type Platform,
  type SnapWindow,
  type Snapshot,
} from "@/lib/socialAnalytics";

const card = "bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 min-w-0";
const input = "w-full border border-brand-border rounded-xl px-3 py-2 text-sm font-semibold text-brand-dark bg-white";
const NA = "未提供";

const blank: EpisodeRecord = {
  episode: "", variant: "", title: "", publishDate: "", fbUrl: "", igUrl: "", character: "", genre: "",
  lengthSec: "", opening: "", firstLaughSec: "", testItem: "", productionTime: "", note: "", updatedAt: "",
};

type Field = Exclude<keyof EpisodeRecord, "updatedAt" | "variant">;
const FIELDS: { key: Field; label: string; type?: string; options?: string[]; placeholder?: string }[] = [
  { key: "episode", label: "集數", placeholder: "EP11" },
  { key: "title", label: "名稱" },
  { key: "publishDate", label: "發布日期", type: "date" },
  { key: "fbUrl", label: "FB 影片網址", type: "url" },
  { key: "igUrl", label: "IG 影片網址", type: "url" },
  { key: "character", label: "主要角色" },
  { key: "genre", label: "劇情類型", options: GENRES },
  { key: "lengthSec", label: "影片長度（秒）", type: "number" },
  { key: "opening", label: "開場方式", options: OPENINGS },
  { key: "firstLaughSec", label: "第一個笑點（秒）", type: "number" },
  { key: "testItem", label: "這集測試的項目", options: TEST_ITEMS },
  { key: "productionTime", label: "製作時間", placeholder: "例如 3 小時" },
  { key: "note", label: "簡易備註" },
];

// 找這筆紀錄對應的貼文（同平台、同集數、版本相符）
const postOf = (posts: LatestPost[], r: EpisodeRecord, pf: Platform) =>
  posts.find((p) => p.platform === pf && p.episode === r.episode && (!r.variant || p.variant === r.variant));

export default function EpisodeRecords({ api }: { api: SocialApi }) {
  const [form, setForm] = useState<EpisodeRecord>(blank);
  const [msg, setMsg] = useState("");
  const records = Object.values(api.store.episodes).sort((a, b) => recordKey(a).localeCompare(recordKey(b)));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const episode = extractEpisode(form.episode) ?? extractEpisode(`EP${form.episode.replace(/\D/g, "")}`);
    if (!episode) return setMsg("請輸入集數，例如 EP11");
    api.saveEpisode({ ...form, episode, updatedAt: new Date().toISOString() });
    setForm(blank);
    setMsg(`已儲存 ${episode}${form.variant ? ` ${form.variant}版` : ""}`);
  };

  return (
    <div className="space-y-4">
      <details className={card} open={!records.length || !!form.updatedAt}>
        <summary className="text-sm font-extrabold text-brand-dark cursor-pointer">
          📝 新增／編輯集數紀錄{form.updatedAt ? `（編輯中：${form.episode}）` : ""}
        </summary>
        <form onSubmit={save} className="mt-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="space-y-1 text-[11px] font-bold text-brand-muted">
                {f.label}
                {f.options ? (
                  <select className={input} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                    <option value="">未填</option>
                    {f.options.map((o) => <option key={o}>{o}</option>)}
                  </select>
                ) : (
                  <input className={input} type={f.type ?? "text"} min={f.type === "number" ? 0 : undefined} placeholder={f.placeholder} maxLength={500} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                )}
              </label>
            ))}
            <label className="space-y-1 text-[11px] font-bold text-brand-muted">
              測試版本
              <select className={input} value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value as EpisodeRecord["variant"] })}>
                <option value="">無</option>
                <option>A</option>
                <option>B</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2 items-center">
            <button className="px-5 py-2 rounded-full bg-brand-orange text-white text-xs font-bold min-h-[40px]">儲存</button>
            {form.updatedAt && <button type="button" className="text-xs underline" onClick={() => setForm(blank)}>取消編輯</button>}
            <span role="status" className="text-xs font-bold text-brand-muted">{msg}</span>
          </div>
        </form>
      </details>

      {!!records.length && (
        <div className={card}>
          <h3 className="text-sm font-extrabold text-brand-dark mb-2">📚 各集紀錄與成效</h3>
          <p className="text-[10px] font-semibold text-brand-muted mb-1">有分 A／B 版時，請填影片網址（或讓貼文標題含「A版」「B版」），數據才對得上。</p>
          <ul className="divide-y divide-brand-border/40">
            {records.map((r) => {
              const fb = postOf(api.posts, r, "FB");
              const ig = postOf(api.posts, r, "IG");
              return (
                <li key={recordKey(r)} className="py-2 text-xs font-semibold text-brand-dark flex flex-wrap justify-between gap-2">
                  <span className="min-w-0 break-words">
                    <b>{r.episode}{r.variant && ` ${r.variant}版`}</b> {r.title}
                    <span className="text-brand-muted">　{[r.genre, r.character, r.opening, r.lengthSec && `${r.lengthSec} 秒`].filter(Boolean).join("・")}</span>
                  </span>
                  <span className="flex gap-3">
                    <span>FB 瀏覽者 {fb?.viewers?.toLocaleString() ?? NA}</span>
                    <span>IG 觸及 {ig?.reach?.toLocaleString() ?? NA}</span>
                    <button type="button" className="underline text-brand-orange" onClick={() => { setForm(r); setMsg(""); }}>編輯</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <AbCompare api={api} records={records} />
    </div>
  );
}

function AbCompare({ api, records }: { api: SocialApi; records: EpisodeRecord[] }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [pf, setPf] = useState<Platform>("IG");
  const [win, setWin] = useState<SnapWindow>("24h");
  const ra = records.find((r) => recordKey(r) === a);
  const rb = records.find((r) => recordKey(r) === b);

  const pick = (r?: EpisodeRecord): Snapshot | null => {
    const p = r && postOf(api.posts, r, pf);
    return p ? windowSnapshot(p, win) : null;
  };
  const sa = pick(ra);
  const sb = pick(rb);
  const la = Number(ra?.lengthSec);
  const lb = Number(rb?.lengthSec);
  const lengthGap = la > 0 && lb > 0 && Math.abs(la - lb) / Math.max(la, lb) > 0.2;

  const rows: [string, (s: Snapshot) => number | null | undefined, string][] = [
    ["瀏覽量", (s) => s.views, ""],
    [pf === "IG" ? "觸及人數" : "瀏覽者", (s) => (pf === "IG" ? s.reach : s.viewers), ""],
    ["前段觀看留存", (s) => s.retention3s, "%"],
    ["平均觀看時間", (s) => s.avgWatchSec, " 秒"],
    ["平均觀看百分比", (s) => s.avgWatchPct, "%"],
    ["完播率", (s) => s.completionRate, "%"],
    ["按讚", (s) => s.likes, ""],
    ["留言", (s) => s.comments, ""],
    ["分享", (s) => s.shares, ""],
    ["收藏", (s) => s.saves, ""],
    ["每千次觸及新增粉絲", (s) => perThousandReach(s.newFollowers, s.reach), ""],
  ];
  const cell = (s: Snapshot | null, get: (s: Snapshot) => number | null | undefined, unit: string) => {
    const v = s ? get(s) : undefined;
    return v === undefined || v === null ? NA : `${v.toLocaleString()}${unit}`;
  };
  const choose = (label: string, value: string, set: (v: string) => void) => (
    <label className="space-y-1 text-[11px] font-bold text-brand-muted">
      {label}
      <select className={input} value={value} onChange={(e) => set(e.target.value)}>
        <option value="">請選擇</option>
        {records.map((r) => <option key={recordKey(r)} value={recordKey(r)}>{r.episode}{r.variant && ` ${r.variant}版`} {r.title}</option>)}
      </select>
    </label>
  );

  return (
    <div className={`${card} space-y-3`}>
      <h3 className="text-sm font-extrabold text-brand-dark">⚖️ A/B 比較</h3>
      {records.length < 2 ? (
        <p className="text-xs font-semibold text-gray-400">先建立至少兩筆集數紀錄（不同集，或同一集 A、B 版）。</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {choose("甲", a, setA)}
            {choose("乙", b, setB)}
            <label className="space-y-1 text-[11px] font-bold text-brand-muted">
              平台
              <select className={input} value={pf} onChange={(e) => setPf(e.target.value as Platform)}>
                <option value="IG">Instagram</option>
                <option value="FB">Facebook</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] font-bold text-brand-muted">
              統計時點
              <select className={input} value={win} onChange={(e) => setWin(e.target.value as SnapWindow)}>
                {SNAP_WINDOWS.map((w) => <option key={w.key} value={w.key}>發布後 {w.label}</option>)}
              </select>
            </label>
          </div>
          {lengthGap && <p className="text-xs font-bold text-amber-700">⚠ 兩支影片長度差超過 20%，比較僅供參考。</p>}
          {ra && rb && (
            <>
              {(!sa || !sb) && <p className="text-xs font-bold text-amber-700">有一邊沒有這個時點的快照，不推算。請在發布後該時點匯出並匯入資料。</p>}
              <table className="w-full text-xs">
                <tbody>
                  {rows.map(([label, get, unit]) => (
                    <tr key={label} className="border-b border-brand-border/30">
                      <th scope="row" className="text-left py-1.5 font-semibold">{label}</th>
                      <td className="text-right font-black">{cell(sa, get, unit)}</td>
                      <td className="text-right font-black pl-3">{cell(sb, get, unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[10px] font-semibold text-brand-muted">一次比較只能看出差異，不能證明原因；同一項目建議重複測試 3 次以上。</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
