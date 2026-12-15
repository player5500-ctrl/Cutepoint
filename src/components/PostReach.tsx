"use client";

import { useState } from "react";

// 貼文觸及率：讀週報匯出的 CSV。IG = 觸及人數 ÷ 追蹤者；FB = 瀏覽者 ÷ 追蹤者
// ponytail: CSV 只存在這台瀏覽器的 localStorage；要跨裝置再改存 Vercel Blob
const STORE_KEY = "cp_post_reach_csv";
const PLATFORMS = ["FB", "IG"] as const;

export interface ReachPost {
  time: string;
  hour: number;
  platform: (typeof PLATFORMS)[number];
  format: string;
  count: number;
  followers: number;
  rate: number; // %
  engagement: number;
}

// 欄位：發文時間,平台,格式,人數,追蹤者,觸及率%（不採用，重新計算）,互動
export function parseReachCsv(text: string): ReachPost[] {
  const [header = "", ...rest] = text.replace(/^﻿/, "").split(/\r?\n/);
  if (!header.startsWith("發文時間") || header.split(",").length !== 7) {
    throw new Error("不是觸及率 CSV（需 7 欄、UTF-8 編碼）");
  }
  const posts = rest.flatMap((line, i): ReachPost[] => {
    if (!/[^,\s]/.test(line)) return [];
    const [time = "", platform, format = "", count, followers, , engagement] = line.split(",");
    const m = /^(?:\d{4}\/)?\d{1,2}\/\d{1,2} (\d{1,2}):\d{2}$/.exec(time.trim());
    const n = Number(count);
    const f = Number(followers);
    const e = Number(engagement);
    if (
      !m ||
      Number(m[1]) > 23 ||
      (platform !== "FB" && platform !== "IG") ||
      !count?.trim() ||
      !(n >= 0) ||
      !(f > 0) ||
      !(e >= 0)
    ) {
      throw new Error(`第 ${i + 2} 列格式錯誤`);
    }
    return [
      { time, hour: Number(m[1]), platform, format, count: n, followers: f, rate: (n / f) * 100, engagement: e },
    ];
  });
  if (!posts.length) throw new Error("CSV 沒有貼文資料");
  return posts;
}

// 「中位數%／則數」，沒有貼文回傳「無貼文」
export function summarize(posts: ReachPost[]): string {
  if (!posts.length) return "無貼文";
  const v = posts.map((p) => p.rate).sort((a, b) => a - b);
  const mid = v.length >> 1;
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  return `${Math.round(median)}%／${v.length}`;
}

function load(): ReachPost[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(STORE_KEY);
    return saved ? parseReachCsv(saved) : [];
  } catch {
    return [];
  }
}

export default function PostReach() {
  const [posts, setPosts] = useState<ReachPost[]>(load);
  const [error, setError] = useState("");

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setPosts(parseReachCsv(text));
      setError("");
      try {
        localStorage.setItem(STORE_KEY, text);
      } catch {
        setError("已顯示，但瀏覽器無法儲存，下次需重新上傳");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "讀取失敗");
    }
  };

  // 固定列 09～23 時（17 時後必列）；若有更早的貼文也一併列出
  const start = Math.min(9, ...posts.map((p) => p.hour));
  const hours = Array.from({ length: 24 - start }, (_, i) => start + i);
  const rows: { label: string; match: (p: ReachPost) => boolean }[] = [
    { label: "整體", match: () => true },
    { label: "Reel", match: (p) => p.format === "Reel" },
    { label: "相片、多圖", match: (p) => p.format !== "Reel" },
    ...hours.map((h) => ({ label: `${String(h).padStart(2, "0")} 時`, match: (p: ReachPost) => p.hour === h })),
  ];
  const followers = PLATFORMS.map((pf) => {
    const f = posts.find((p) => p.platform === pf)?.followers;
    return f ? `${pf} ${f}` : null;
  }).filter(Boolean);

  return (
    <section className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-black text-brand-dark">🎯 貼文觸及率</h2>
        <label className="text-xs font-bold text-brand-muted flex flex-wrap items-center gap-2">
          上傳週報 CSV
          <input
            type="file"
            accept=".csv,text/csv"
            className="text-xs max-w-full"
            onChange={(e) => upload(e.target.files?.[0])}
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="text-xs font-bold text-red-700">
          {error}
        </p>
      )}

      {posts.length === 0 ? (
        <p className="text-xs text-gray-400 font-semibold py-4 text-center">
          尚無資料，請上傳「FB_IG_觸及率」CSV
        </p>
      ) : (
        <>
          <p className="text-[11px] font-semibold text-brand-muted">
            中位數／則數。追蹤者：{followers.join("、")}。IG 用觸及人數，FB 用瀏覽者；含非追蹤者，可超過 100%。
          </p>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-brand-muted border-b border-brand-border/60">
                <th className="text-left py-2 font-bold">項目</th>
                {PLATFORMS.map((pf) => (
                  <th key={pf} className="text-right py-2 font-bold">{pf}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-b border-brand-border/30 last:border-0">
                  <th scope="row" className="text-left py-1.5 font-semibold text-brand-dark">{row.label}</th>
                  {PLATFORMS.map((pf) => {
                    const v = summarize(posts.filter((p) => p.platform === pf && row.match(p)));
                    return (
                      <td
                        key={pf}
                        className={`text-right py-1.5 ${v === "無貼文" ? "text-gray-400" : "font-black text-brand-dark"}`}
                      >
                        {v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          <details>
            <summary className="text-xs font-bold text-brand-dark cursor-pointer">逐則明細（{posts.length} 則）</summary>
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-xs whitespace-nowrap">
                <thead>
                  <tr className="text-brand-muted border-b border-brand-border/60">
                    {["發文時間", "平台", "格式", "人數", "觸及率", "互動"].map((h) => (
                      <th key={h} className="text-right first:text-left py-2 pl-2 first:pl-0 font-bold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {posts.map((p, i) => (
                    <tr key={i} className="border-b border-brand-border/30 last:border-0">
                      {[p.time, p.platform, p.format, p.count.toLocaleString(), `${Math.round(p.rate)}%`, p.engagement].map(
                        (c, j) => (
                          <td key={j} className="text-right first:text-left py-1.5 pl-2 first:pl-0 font-semibold text-brand-dark">{c}</td>
                        )
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
