"use client";

// 一鍵 UTM 網址：選活動 → 輸入貼文／集數代號 → 一鍵複製 FB 或 IG 網址。
// 編碼、既有網址參數、重複 UTM 都由 buildUtmUrl 處理（見 socialAnalytics.ts）。

import { useState } from "react";
import { UTM_ACTIVITIES, buildUtmUrl } from "@/lib/socialAnalytics";

const PLATFORMS = [
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
] as const;

export default function UtmBuilder() {
  const [activity, setActivity] = useState(UTM_ACTIVITIES[0].key);
  const [code, setCode] = useState("");
  const [base, setBase] = useState("");
  const [copied, setCopied] = useState<string>("");
  const act = UTM_ACTIVITIES.find((a) => a.key === activity)!;

  const results = PLATFORMS.map((p) => ({ ...p, r: buildUtmUrl({ base, platform: p.key, activity, code }) }));
  // 還沒輸入代號時不顯示紅字錯誤，只顯示提示
  const waiting = act.needsCode && !code.trim();

  const copy = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(key);
      setTimeout(() => setCopied(""), 2500);
    } catch {
      /* 剪貼簿不可用時，使用者仍可點網址欄全選後手動複製 */
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 space-y-3 min-w-0">
      <h3 className="text-sm font-extrabold text-brand-dark flex items-center gap-1.5">
        <span>🔗</span> 一鍵 UTM 網址
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1 text-[11px] font-bold text-brand-muted">
          活動
          <select
            value={activity}
            onChange={(e) => setActivity(e.target.value)}
            className="w-full border border-brand-border rounded-xl px-3 py-2 text-sm font-semibold text-brand-dark bg-white"
          >
            {UTM_ACTIVITIES.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        {act.needsCode && (
          <label className="space-y-1 text-[11px] font-bold text-brand-muted">
            貼文或集數代號
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={act.codeHint}
              maxLength={60}
              className="w-full border border-brand-border rounded-xl px-3 py-2 text-sm font-semibold text-brand-dark"
            />
          </label>
        )}
      </div>

      {waiting ? (
        <p className="text-[11px] font-semibold text-brand-muted">輸入{act.codeHint}後，會自動產生 FB、IG 網址。</p>
      ) : (
        <div className="space-y-2">
          {results.map(({ key, label, r }) => (
            <div key={key} className="bg-gray-50 border border-gray-200 rounded-2xl p-3 space-y-2">
              {r.error ? (
                <p role="alert" className="text-xs font-bold text-red-700">{r.error}</p>
              ) : (
                <>
                  <input
                    readOnly
                    value={r.url}
                    aria-label={`${label} 網址`}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full bg-transparent text-[10px] sm:text-[11px] font-mono text-brand-dark break-all"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copy(key, r.url!)}
                      className="px-3 py-1.5 rounded-full text-[11px] font-bold bg-brand-orange hover:bg-brand-orange-hover text-white shadow-sm transition-all"
                    >
                      {copied === key ? "✓ 已複製" : `複製 ${label} 網址`}
                    </button>
                    {r.note && <span className="text-[10px] font-semibold text-brand-muted">{r.note}</span>}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <details>
        <summary className="text-[11px] font-bold text-brand-muted cursor-pointer">進階：指定其他落地頁</summary>
        <label className="block mt-2 space-y-1 text-[11px] font-bold text-brand-muted">
          網址（預設首頁；已有的網址參數會保留，舊的 UTM 會被取代）
          <input
            value={base}
            onChange={(e) => setBase(e.target.value)}
            placeholder="https://cutepoint.vercel.app/calculator"
            className="w-full border border-brand-border rounded-xl px-3 py-2 text-xs font-semibold text-brand-dark"
          />
        </label>
      </details>
    </div>
  );
}
