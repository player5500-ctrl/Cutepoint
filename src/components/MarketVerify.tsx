"use client";

// 成效驗證：發布前預測 vs 平台實際快照。平台、系列、時點分開比較
import { useEffect, useState } from "react";
import { box, btn, call, field, tw } from "@/components/MarketRoom";
import { modelsOf, SERIES } from "@/lib/market";
import { ACTUALS, cellText, MIN_VALID, PLATFORM_NAME, verify, type Advice, type P3, type Tracked } from "@/lib/marketVerify";
import { WIN_LABEL, type Win } from "@/lib/reels";
import type { EpisodeRow } from "@/lib/socialAnalytics";

const HIDE = ["網站導流", "試算", "詢價", "實際成交"];
export default function MarketVerify({ open, episodes, episodePeriod }: { open: (id: string) => void; episodes: EpisodeRow[] | null; episodePeriod: string }) {
  const [data, setData] = useState<{ works: Tracked[]; advice: Advice[]; platformError: string } | null>(null);
  const [error, setError] = useState("");
  const [pf, setPf] = useState<P3>("FB");
  const [win, setWin] = useState<Win>("h72");
  const [series, setSeries] = useState("鳥有歪理");
  const [model, setModel] = useState("B1.0");
  useEffect(() => { call("?view=verify").then(setData).catch((e) => setError(e.message)); }, []);
  if (error) return <p role="alert" className={`${box} p-5 text-xs font-bold text-rose-700`}>讀取失敗：{error}</p>;
  if (!data) return <p className={`${box} p-10 text-center text-xs font-bold text-brand-muted`}>載入中…</p>;
  const against = model === "V1.2" ? "V1.1" : "V1.2"; // 對照用的舊規則
  const r = pf === "YT" ? null : verify(data.works, pf, series, win, model);
  const other = pf === "YT" ? null : verify(data.works, pf, series, win, against);
  const works = data.works.filter((w) => w.series === series);
  const advice = data.advice.filter((a) => a.platform === pf && a.series === series && a.model === model);
  const rank = (n: number | null) => (n === null ? "未提供" : `第 ${n}`);
  const seg = (on: boolean) => `${btn} ${on ? "!bg-brand-dark !text-white" : ""}`;

  return (
    <div className="space-y-4">
      <div className={`${box} p-3 sm:p-4 flex flex-wrap gap-2 items-center`}>
        <div role="group" aria-label="平台" className="flex gap-1">{(["FB", "IG", "YT"] as const).map((x) => <button key={x} type="button" aria-pressed={pf === x} className={seg(pf === x)} onClick={() => setPf(x)}>{PLATFORM_NAME[x]}</button>)}</div>
        <div role="group" aria-label="觀察時間" className="flex gap-1">{(["h24", "h72", "d7"] as const).map((x) => <button key={x} type="button" aria-pressed={win === x} className={seg(win === x)} onClick={() => setWin(x)}>{WIN_LABEL[x]}</button>)}</div>
        <select aria-label="系列" className={`${field} !w-auto`} value={series} onChange={(e) => { setSeries(e.target.value); setModel(e.target.value === "鳥有歪理" ? "B1.0" : "V2.0"); }}>{SERIES.map((s) => <option key={s}>{s}</option>)}</select>
        {pf !== "YT" && <div role="group" aria-label="評分模型" className="flex flex-wrap gap-1">{modelsOf("video").map((m) => m.id).map((x) => <button key={x} type="button" aria-pressed={model === x} className={seg(model === x)} onClick={() => setModel(x)}>{x}</button>)}</div>}
      </div>
      {data.platformError && <p className="text-xs font-bold text-amber-700">{data.platformError} 資料讀取失敗，這次的驗證不完整。</p>}

      {r ? (
        <>
          {!r.enough && <p className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm font-black text-amber-800">樣本不足，持續累積中（{r.valid}／{MIN_VALID} 支有效作品）<span className="block text-xs font-semibold mt-1">滿 10 支才計算命中率與相關程度。下表排名僅供參考。</span></p>}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {([["可驗證作品", String(r.valid)], ["預測前三名命中", r.enough ? r.top3 : "樣本不足"], [`${model} 排名相關程度`, r.rho === null ? (r.enough ? "無法計算" : "樣本不足") : `${r.rho}（-1～1）`], [`${against} 對照`, other!.rho === null ? "樣本不足" : `${other!.rho}（${other!.valid} 支）`]] as const).map(([k, v]) => <div key={k} className={`${box} p-4`}><span className="block text-[11px] font-bold text-brand-muted">{k}</span><span className="block text-lg font-black text-brand-dark">{v}</span></div>)}
          </div>
          <section className={`${box} p-4 sm:p-5 space-y-2`}>
            <h4 className="text-sm font-black text-brand-dark">預測與實際排名（{PLATFORM_NAME[pf]}・{series}・{WIN_LABEL[win]}・{model}）</h4>
            {r.rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-xs font-semibold text-brand-dark"><thead><tr className="text-left text-brand-muted">{["作品名稱", "發布日期", "劇本預測分數", "文案預測分數（另列）", "AI預測排名", "實際播放排名", "實際留存排名", "實際分享排名", "實際增粉排名", "預測偏差", "改善建議"].map((h) => <th key={h} className="py-1 pr-3 whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{r.rows.map((x) => <tr key={x.t.id} className="border-t border-brand-border/60"><td className="py-2 pr-3"><button type="button" className="underline text-left" onClick={() => open(x.t.id)}>{x.t.name}</button></td><td className="pr-3 whitespace-nowrap">{tw(x.at)}</td><td className="pr-3">{x.score}</td><td className="pr-3">{x.t.post ? x.t.post["C2.0"] ?? x.t.post["C1.1"] ?? x.t.post["C1.0"] ?? "未評估" : "未提供"}</td><td className="pr-3">{rank(x.pred)}</td><td className="pr-3">{rank(x.views)}</td><td className="pr-3">{rank(x.retention)}</td><td className="pr-3">{rank(x.share)}</td><td className="pr-3">{rank(x.fans)}</td><td className="pr-3 whitespace-nowrap">{x.gap > 0 ? `高估 ${x.gap} 名` : x.gap < 0 ? `低估 ${-x.gap} 名` : "一致"}</td><td>{r.enough ? x.advice : "累積中"}</td></tr>)}</tbody></table></div> : <p className="text-xs font-bold text-brand-muted">還沒有可以驗證的作品。在市調結果按「加入成效追蹤」，影片發布後配對即可。</p>}
            <p className="text-[11px] font-semibold text-brand-muted">分享排名＝每千次播放分享數（分享 ÷ 播放 × 1,000）。偏差＝播放排名與預測排名的差。排名只用劇本預測分數；文案分數另列。同一支影片的成效同時受劇本、成片、貼文與發布時段影響，不能當成其中任何一欄單獨造成的結果。每個模型只驗證當時真的用它預測的作品：B1.0（鳥有歪理）、V2.0（其他劇本）是審查後計分，V1.x 是舊規則，不互相換算。</p>
            {r.enough && (r.over.length > 0 || r.under.length > 0) && <p className="text-xs font-semibold">預測過高：{r.over.join("、") || "無"}｜預測過低：{r.under.join("、") || "無"}</p>}
          </section>
          {r.skipped.length > 0 && <details className={box}><summary className="px-5 py-3 text-xs font-extrabold cursor-pointer">沒有列入驗證（{r.skipped.length} 筆）</summary><ul className="px-5 pb-4 text-xs font-semibold list-disc list-inside">{r.skipped.map((s) => <li key={s.name + s.why}>{s.name}：{s.why}</li>)}</ul></details>}
          {advice.length > 0 && <details open className={box}><summary className="px-5 py-3 text-xs font-extrabold cursor-pointer">模型改善建議（每滿 10 支自動產生，不會自動改權重）</summary>{[...advice].reverse().map((a) => <div key={a.key} className="px-5 pb-4 text-xs font-semibold"><p className="font-black">{tw(a.at)}｜前 {a.count} 支｜相關程度 {a.rho ?? "無法計算"}</p><ul className="list-disc pl-5">{a.lines.map((l) => <li key={l}>{l}</li>)}</ul></div>)}</details>}
        </>
      ) : <p className={`${box} p-4 text-xs font-bold text-brand-muted`}>YouTube 只列原生數字，不排名也不計算比率（沿用後台既有的 YouTube 政策規則）。</p>}

      <section className="space-y-3">
        <h4 className="text-sm font-black text-brand-dark">各作品實際數據（{PLATFORM_NAME[pf]}・{WIN_LABEL[win]}）</h4>
        {!works.length && <p className={`${box} p-5 text-xs font-bold text-brand-muted`}>這個系列還沒有加入追蹤的作品。</p>}
        {works.map((w) => {
          const v = w.videos.find((x) => x.platform === pf), a = v?.windows[win];
          const ga = series === "鳥事四起" && w.episode ? episodes?.find((e) => e.episode === w.episode) : undefined;
          return (
            <details key={w.id} className={box}>
              <summary className="px-4 py-3 text-xs sm:text-sm font-extrabold text-brand-dark cursor-pointer">{w.name}　<span className="text-brand-muted">{!v ? (w.gone.includes(pf) ? "影片已不在平台資料中" : "等待發布或配對") : `${cellText(a!.cells.播放量)}${typeof a!.cells.播放量 === "number" ? " 次播放" : ""}`}</span></summary>
              <div className="px-4 pb-4 text-xs font-semibold text-brand-dark space-y-2">
                {v && a && <><p className="text-brand-muted">{v.title.slice(0, 40)}｜{tw(v.at)} 發布｜{a.note} {v.url && <a href={v.url} target="_blank" rel="noopener noreferrer" className="underline">開啟 ↗</a>}</p><dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">{ACTUALS.filter((k) => !HIDE.includes(k)).map((k) => <div key={k} className="rounded-xl bg-gray-50 border border-gray-200 p-2"><dt className="text-[11px] text-brand-muted">{k}</dt><dd className={typeof a.cells[k] === "number" ? "font-black text-base" : "text-gray-500"}>{cellText(a.cells[k])}</dd></div>)}</dl></>}
                <p className="text-brand-muted">網站導流：{ga ? `FB ${ga.fbSessions}、IG ${ga.igSessions} 個工作階段；其中有試算 ${ga.calcSessions}、詢價 ${ga.inquirySessions}（GA4 集數 UTM，${episodePeriod}，兩平台合計，不是 ${WIN_LABEL[win]} 數據）` : "未提供（沒有這一集的 UTM 資料）"}。實際成交：未提供（無法歸因到單支影片）。</p>
              </div>
            </details>
          );
        })}
      </section>
    </div>
  );
}
