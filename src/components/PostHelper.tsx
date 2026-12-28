"use client";

// 發文助手：貼上文案 → 自動辨識集數／活動 → 照畫面步驟複製：FB 一步（文案＋追蹤網址）、
// IG 兩步（① 文案 ② 限時動態追蹤網址）；另有 IG 個人檔案固定網址。不需要手動填任何 UTM 參數。
// 辨識與網址規則在 socialAnalytics.ts（composePost），這裡只負責畫面與複製。
// 文案只存在這個畫面的記憶體，不送到伺服器、不寫入 localStorage。

import { useMemo, useState } from "react";
import { UTM_ACTIVITIES, composePost } from "@/lib/socialAnalytics";

type CopyKey = "fb" | "ig" | "story" | "bio";

export default function PostHelper() {
  const [text, setText] = useState("");
  const [episode, setEpisode] = useState("");
  const [activity, setActivity] = useState("");
  const [variant, setVariant] = useState<"" | "A" | "B">("");
  const [copied, setCopied] = useState<CopyKey | "">("");
  const [manual, setManual] = useState<string>(""); // 剪貼簿失敗時，顯示可手動複製的內容

  const pack = useMemo(() => composePost({ text, episode, activity: activity || undefined, variant: variant || undefined }), [text, episode, activity, variant]);
  const ready = text.trim() !== "" && !pack.error;
  // 個人檔案網址與文案無關，永遠可複製
  const bioUrl = useMemo(() => composePost({ text: "x" }).bioUrl, []);

  const copy = async (key: CopyKey, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setManual("");
      setCopied(key);
      setTimeout(() => setCopied(""), 2500);
    } catch {
      // 不假裝成功：改顯示文字框讓使用者長按／全選複製
      setCopied("");
      setManual(value);
    }
  };

  const btn =
    "px-4 py-2.5 rounded-full text-xs font-bold shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed min-h-[44px]";
  const primary = `${btn} bg-brand-orange hover:bg-brand-orange-hover text-white`;
  const ghost = `${btn} bg-white border border-brand-border text-brand-dark hover:bg-gray-50`;
  const step = "text-[11px] font-semibold text-brand-muted leading-relaxed";

  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 space-y-3 min-w-0">
      <h3 className="text-sm font-extrabold text-brand-dark flex items-center gap-1.5">
        <span>✍️</span> 發文助手
      </h3>
      <p className="text-[11px] font-semibold text-brand-muted leading-relaxed">
        貼上準備發布的文案，系統自動辨識集數與活動、加上追蹤網址。你只要複製、貼到 FB／IG 發布。
      </p>

      <label className="block space-y-1 text-[11px] font-bold text-brand-muted">
        貼文文案
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={5}
          maxLength={5000}
          placeholder="貼上文案，例如：《鳥事四起》EP05 …"
          className="w-full border border-brand-border rounded-2xl px-3 py-2 text-sm font-semibold text-brand-dark"
        />
      </label>

      {text.trim() !== "" && pack.error && (
        <p role="alert" className="text-xs font-bold text-red-700">{pack.error}</p>
      )}

      {ready && (
        <>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
            <span className={`rounded-full px-2.5 py-1 ${pack.recognized ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
              活動：{pack.activityLabel}
              {!pack.recognized && "（未辨識）"}
            </span>
            {(pack.activity === "bird_drama" || pack.activity === "bird_logic") && (
              <span className={`rounded-full px-2.5 py-1 ${pack.episode ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
                集數：{pack.episode ?? "未辨識"}
              </span>
            )}
          </div>
          {pack.notes.map((n) => (
            <p key={n} className="text-[11px] font-semibold text-amber-800">{n}</p>
          ))}

          {/* 照順序按就好：FB 一步、IG 兩步（內文導到個人檔案＋限時動態連結貼紙） */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-3 space-y-2">
              <p className="text-xs font-black text-brand-dark">Facebook（1 步）</p>
              <button type="button" className={`${primary} w-full`} onClick={() => copy("fb", pack.fbText)}>
                {copied === "fb" ? "✓ 已複製" : "複製 FB 完整文案＋追蹤網址"}
              </button>
              <p className={step}>貼到 FB 發布，網址已經在文案最後。</p>
            </div>
            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-3 space-y-2">
              <p className="text-xs font-black text-brand-dark">Instagram（2 步）</p>
              <button type="button" className={`${primary} w-full`} onClick={() => copy("ig", pack.igText)}>
                {copied === "ig" ? "✓ 已複製" : "① 複製 IG 完整文案"}
              </button>
              <p className={step}>貼到 IG 發布 Reel／貼文。文案不含網址（IG 內文的網址不能點），只會請觀眾到個人檔案點連結。</p>
              <button type="button" className={`${primary} w-full`} onClick={() => copy("story", pack.storyUrl)}>
                {copied === "story" ? "✓ 已複製" : "② 複製 IG 限時動態追蹤網址"}
              </button>
              <p className={step}>在剛發的 Reel 按分享（紙飛機）→「加到限時動態」→ 貼紙 →「連結」→ 貼上網址 → 發布。</p>
            </div>
          </div>

          <details>
            <summary className="text-[11px] font-bold text-brand-muted cursor-pointer">預覽 FB 文案</summary>
            <pre className="mt-2 whitespace-pre-wrap break-words text-[11px] font-semibold text-brand-dark bg-gray-50 border border-gray-200 rounded-2xl p-3">
              {pack.fbText}
            </pre>
          </details>
        </>
      )}

      {manual && (
        <label className="block space-y-1 text-[11px] font-bold text-red-700">
          無法自動複製，請全選下方文字後手動複製
          <textarea
            readOnly
            value={manual}
            rows={4}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full border border-red-200 rounded-2xl px-3 py-2 text-xs font-semibold text-brand-dark"
          />
        </label>
      )}

      <div className="border-t border-brand-border/50 pt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={ghost} onClick={() => copy("bio", bioUrl)}>
          {copied === "bio" ? "✓ 已複製" : "複製 IG 個人檔案固定網址"}
        </button>
        <span className="text-[10px] font-semibold text-brand-muted flex-1 min-w-[180px]">
          放在 IG 個人檔案一次即可（固定網址），不歸因到單一集數。
        </span>
      </div>

      <details>
        <summary className="text-[11px] font-bold text-brand-muted cursor-pointer">辨識不對？手動修正</summary>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
          <label className="space-y-1 text-[11px] font-bold text-brand-muted">
            A/B 測試版本（文案含「A版」「版本B」會自動辨識）
            <select value={variant} onChange={(e) => setVariant(e.target.value as "" | "A" | "B")} className="w-full border border-brand-border rounded-xl px-3 py-2 text-sm font-semibold text-brand-dark bg-white">
              <option value="">自動辨識</option>
              <option>A</option>
              <option>B</option>
            </select>
          </label>
          <label className="space-y-1 text-[11px] font-bold text-brand-muted">
            活動
            <select
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
              className="w-full border border-brand-border rounded-xl px-3 py-2 text-sm font-semibold text-brand-dark bg-white"
            >
              <option value="">自動辨識</option>
              {UTM_ACTIVITIES.filter((a) => a.key !== "bio").map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11px] font-bold text-brand-muted">
            集數（選填）
            <input
              value={episode}
              onChange={(e) => setEpisode(e.target.value)}
              placeholder="例如 EP05 或 5"
              maxLength={12}
              className="w-full border border-brand-border rounded-xl px-3 py-2 text-sm font-semibold text-brand-dark"
            />
          </label>
        </div>
      </details>
    </div>
  );
}
