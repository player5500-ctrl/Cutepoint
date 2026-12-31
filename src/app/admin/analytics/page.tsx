"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import AdminGate, { getAdminKey } from "@/components/AdminGate";
import UtmBuilder from "@/components/UtmBuilder";
import PostHelper from "@/components/PostHelper";
import { BestTime, EpisodePanel, PlatformCompare, SocialImport, SyncStatus, TopPosts, useSocialStore } from "@/components/PostReach";
import EpisodeRecords from "@/components/EpisodeRecords";
import ReelTracker from "@/components/ReelTracker";
import { Experiments, IssueList, SeriesPanel, UnifiedList, type SetCategory } from "@/components/Unified";
import { PlatformSwitch, takeYouTubeResult, useYouTube, WorksPanel, YouTubeConnection, youtubeIssues, YouTubeList, YouTubeTracker, type View } from "@/components/YouTube";
import { emptyReelStore, type ReelStore } from "@/lib/reels";
import MarketRoom from "@/components/MarketRoom";
import Leads, { postInfo, unreadPlatforms, useLeads } from "@/components/Leads";
import { cards, leadWeekly } from "@/lib/leads";
import { enrich, qualityIssues, smartText, smartWeekly, unify } from "@/lib/unified";
import {
  TZ,
  buildHealth,
  coverage,
  followersByPlatform,
    reviewReels,
  fmtRange,
  pctChange,
  resolvePeriod,
  taipeiDate,
  type ApiStatus,
  type CutepointAnalytics,
  type FbTrendRow,
  type HealthIssue,
  type Period,
  type RangeKey,
  type SocialAnalytics,
} from "@/lib/socialAnalytics";

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: "7d", label: "近 7 個完整日" },
  { key: "30d", label: "近 30 個完整日" },
  { key: "custom", label: "自訂期間" },
  { key: "today", label: "今天" },
];

interface ApiResponse {
  configured: boolean;
  status: ApiStatus;
  stale: boolean;
  period?: Period;
  provisional?: boolean;
  lastSuccessAt?: string;
  missingEnv?: string[];
  data: CutepointAnalytics | null;
  error?: string;
}

// 事件名稱中文對照
const eventLabels: { [key: string]: string } = {
  page_view: "頁面瀏覽",
  calculate_price: "試算報價",
  submit_inquiry: "送出詢價",
  click_line: "點擊 LINE",
  click_facebook: "點擊 FB",
  view_calculator: "進入試算頁",
  open_inquiry: "開啟詢價表",
  session_start: "開始工作階段",
  first_visit: "首次造訪",
  scroll: "頁面捲動",
  user_engagement: "使用者互動",
};

const TABS = ["經營總覽", "平台成效", "影片系列分析", "數據檢查與改善", "24H／72H／7天", "社群商機", "AI 市調室"] as const;

const STATUS_TEXT: Record<ApiStatus, string> = {
  ok: "正常",
  stale: "更新失敗，顯示上次成功的資料",
  error: "更新失敗",
  not_configured: "尚未設定",
};

// yyyymmdd → m/d
function formatGaDate(d: string): string {
  if (d.length !== 8) return d;
  return `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))}`;
}

// 百分比顯示：null（分母為 0／無資料）顯示「—」，真實 0 才顯示 0%
function formatPct(v: number | null): string {
  return v === null || !Number.isFinite(v) ? "—" : `${v}%`;
}

function StatCard({
  label,
  value,
  accent,
  icon,
  hint,
  delta,
}: {
  label: string;
  value: string;
  accent: string;
  icon: string;
  hint?: string;
  delta?: ReactNode;
}) {
  return (
    <div className="bg-white p-4 sm:p-5 rounded-3xl border border-brand-border shadow-sm min-w-0" title={hint}>
      <span className={`text-[10px] font-bold tracking-wider block truncate ${accent}`}>
        {icon} {label}
      </span>
      <span className={`text-xl sm:text-2xl font-black mt-1 block ${accent}`}>{value}</span>
      {delta !== undefined && <span className="text-[10px] font-bold text-brand-muted block mt-0.5">{delta}</span>}
    </div>
  );
}

// 較上期：上期沒有資料時不顯示百分比
function Delta({ cur, prev }: { cur: number; prev: number }) {
  const c = pctChange(cur, prev);
  if (c === null) return <>上期無資料</>;
  return (
    <>
      較上期 <span className={c > 0 ? "text-emerald-600" : c < 0 ? "text-rose-600" : ""}>{c > 0 ? "+" : ""}{c}%</span>
    </>
  );
}

function Section({ n, title, sub, children }: { n: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 sm:space-y-4" aria-labelledby={`sec-${n}`}>
      <div className="flex flex-wrap items-baseline gap-2 pt-2">
        <h2 id={`sec-${n}`} className="text-base sm:text-lg font-black text-brand-dark">
          {title}
        </h2>
        {sub && <span className="text-[11px] font-semibold text-brand-muted">{sub}</span>}
      </div>
      {children}
    </section>
  );
}

function RankList({
  title,
  icon,
  rows,
  emptyText,
}: {
  title: string;
  icon: string;
  rows: { label: string; value: number }[];
  emptyText: string;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 min-w-0">
      <h3 className="text-sm font-extrabold text-brand-dark mb-4 flex items-center gap-1.5">
        <span>{icon}</span> {title}
      </h3>
      {rows.length === 0 ? (
        <p className="text-xs text-gray-400 font-semibold py-6 text-center">{emptyText}</p>
      ) : (
        <div className="space-y-3">
          {rows.map((row, idx) => (
            <div key={`${row.label}-${idx}`} className="space-y-1 min-w-0">
              <div className="flex justify-between items-center text-xs font-semibold gap-2">
                <span className="text-brand-dark truncate min-w-0" title={row.label}>
                  <span className="text-brand-muted mr-1.5">{idx + 1}.</span>
                  {row.label}
                </span>
                <span className="text-brand-orange font-black shrink-0">{row.value.toLocaleString()}</span>
              </div>
              <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-brand-orange/70 rounded-full" style={{ width: `${Math.max((row.value / max) * 100, 2)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// 社群沒有 UTM 資料時的提示
function NoUtmNotice({ name }: { name: string }) {
  return (
    <div className="bg-sky-50 border border-sky-200 rounded-2xl px-4 py-3 text-[11px] sm:text-xs font-semibold text-sky-800 leading-relaxed">
      目前尚無可辨識的 {name} UTM 流量。請用上方「一鍵 UTM 網址」產生 {name} 專用連結再發文。
    </div>
  );
}

// 熱門活動 / 貼文表格（手機版可橫向捲動、長名稱截斷）
function FbTable({
  title,
  icon,
  headers,
  rows,
  emptyText,
}: {
  title: string;
  icon: string;
  headers: string[];
  rows: { name: string; cells: string[] }[];
  emptyText: string;
}) {
  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 min-w-0">
      <h3 className="text-sm font-extrabold text-brand-dark mb-4 flex items-center gap-1.5">
        <span>{icon}</span> {title}
      </h3>
      {rows.length === 0 ? (
        <p className="text-xs text-gray-400 font-semibold py-6 text-center">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-xs min-w-[320px]">
            <thead>
              <tr className="text-brand-muted border-b border-brand-border/60">
                <th className="text-left py-2 pr-2 font-bold">{headers[0]}</th>
                {headers.slice(1).map((h) => (
                  <th key={h} className="text-right py-2 pl-2 font-bold whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={`${row.name}-${idx}`} className="border-b border-brand-border/30 last:border-0">
                  <td className="py-2 pr-2 font-semibold text-brand-dark max-w-[140px] sm:max-w-[220px]">
                    <span className="block truncate" title={row.name}>
                      <span className="text-brand-muted mr-1.5">{idx + 1}.</span>
                      {row.name}
                    </span>
                  </td>
                  {row.cells.map((c, i) => (
                    <td key={i} className="py-2 pl-2 text-right font-black text-brand-dark whitespace-nowrap">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// 每日趨勢（三組長條：工作階段 / 詢價 / LINE 點擊）
function FbTrendChart({ name, trend }: { name: string; trend: FbTrendRow[] }) {
  const max = Math.max(...trend.flatMap((t) => [t.sessions, t.inquiries, t.lineClicks]), 1);
  return (
    <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-brand-dark flex items-center gap-1.5">
          <span>📊</span> {name} 每日趨勢
        </h3>
        <div className="flex flex-wrap gap-3 text-[10px] font-bold text-brand-muted">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500 inline-block" />
            工作階段
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-brand-orange inline-block" />
            詢價
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-green-500 inline-block" />
            LINE 點擊
          </span>
        </div>
      </div>
      {trend.length === 0 ? (
        <p className="text-xs text-gray-400 font-semibold py-6 text-center">尚無趨勢數據</p>
      ) : (
        <div className="overflow-x-auto -mx-1 px-1">
          <div className="flex items-end gap-2 h-40" style={{ minWidth: `${Math.max(trend.length * 44, 280)}px` }}>
            {trend.map((t) => (
              <div
                key={t.date}
                className="flex-1 flex flex-col items-center gap-1 h-full justify-end min-w-[36px]"
                title={`${formatGaDate(t.date)}：${t.sessions} 工作階段 / ${t.inquiries} 詢價 / ${t.lineClicks} LINE 點擊`}
              >
                <div className="flex items-end gap-0.5 w-full h-full justify-center">
                  <div className="w-1/3 max-w-3 bg-indigo-500/80 rounded-t" style={{ height: `${Math.max((t.sessions / max) * 100, 2)}%` }} />
                  <div className="w-1/3 max-w-3 bg-brand-orange/80 rounded-t" style={{ height: `${Math.max((t.inquiries / max) * 100, 2)}%` }} />
                  <div className="w-1/3 max-w-3 bg-green-500/80 rounded-t" style={{ height: `${Math.max((t.lineClicks / max) * 100, 2)}%` }} />
                </div>
                <span className="text-[9px] font-bold text-gray-400 whitespace-nowrap">{formatGaDate(t.date)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// 單一社群來源的導流明細（Facebook / Instagram 共用，放在「進階」）
function SourceSection({ name, short, icon, s }: { name: string; short: string; icon: string; s: SocialAnalytics }) {
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-black text-brand-dark flex items-center gap-1.5 pt-2">
        <span>{icon}</span> {name} 導流明細
      </h3>
      {!s.hasUtm && <NoUtmNotice name={name} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label={`${short} 導入工作階段`} value={s.sessions.toLocaleString()} accent="text-indigo-600" icon="🚪" />
        <StatCard label={`${short} 自然／付費`} value={`${s.organicSessions}／${s.paidSessions}`} accent="text-teal-600" icon="🌱" hint="utm_medium 分類；無 UTM 的 referral 視為自然" />
        <StatCard label={`${short} 詢價轉換率`} value={formatPct(s.conversionRate)} accent="text-brand-orange" icon="🎯" hint="有詢價的工作階段 ÷ 導入工作階段（同為工作階段口徑）；無導入流量顯示 —" />
        <StatCard label={`${short} 事件數（試算／LINE／詢價）`} value={`${s.calculatePrice}／${s.lineClicks}／${s.inquiries}`} accent="text-purple-600" icon="🧮" hint="事件次數，同一人可重複計算" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <FbTable
          title={`${name} 熱門活動 Top 5`}
          icon="🏅"
          headers={["活動名稱（utm_campaign）", "工作階段", "詢價", "轉換率"]}
          rows={s.topCampaigns.map((c) => ({ name: c.name, cells: [c.sessions.toLocaleString(), c.inquiries.toLocaleString(), formatPct(c.conversionRate)] }))}
          emptyText={`尚無帶 utm_campaign 的 ${name} 流量`}
        />
        <FbTable
          title={`${name} 熱門貼文 Top 5`}
          icon="📝"
          headers={["貼文名稱（utm_content）", "工作階段", "詢價", "LINE"]}
          rows={s.topContents.slice(0, 5).map((c) => ({ name: c.name, cells: [c.sessions.toLocaleString(), c.inquiries.toLocaleString(), c.lineClicks.toLocaleString()] }))}
          emptyText={`尚無帶 utm_content 的 ${name} 流量`}
        />
        <FbTrendChart name={name} trend={s.trend} />
        <RankList title={`${name} 來源明細`} icon="🔍" rows={s.sources.map((x) => ({ label: x.source, value: x.sessions }))} emptyText={`尚無 ${name} 導入流量`} />
      </div>
    </div>
  );
}

function HealthList({ issues }: { issues: HealthIssue[] }) {
  if (!issues.length) return <p className="text-xs font-semibold text-emerald-700">✓ 目前沒有需要處理的數據問題。</p>;
  const icon = { error: "⛔", warn: "⚠️", info: "ℹ️" } as const;
  return (
    <ul className="space-y-2">
      {issues.map((h) => (
        <li key={h.id} className="text-xs font-semibold text-brand-dark">
          <span className="mr-1">{icon[h.level]}</span>
          <span className="font-black">{h.title}</span>
          <span className="block text-brand-muted pl-5">{h.detail}</span>
        </li>
      ))}
    </ul>
  );
}

function AnalyticsPanel() {
  const social = useSocialStore();
  const [tab, setTab] = useState(0);
  const [loading, setLoading] = useState(true);
  const [resp, setResp] = useState<ApiResponse | null>(null);
  const [fetchError, setFetchError] = useState("");
  const [range, setRange] = useState<RangeKey>("7d");
  const today = taipeiDate();
  const [custom, setCustom] = useState({ start: "", end: "" });
  const [copied, setCopied] = useState(false);

  const query = (r: RangeKey, c: { start: string; end: string }, refresh = false) =>
    `/api/admin/analytics/cutepoint?range=${r}${r === "custom" ? `&start=${c.start}&end=${c.end}` : ""}${refresh ? "&refresh=1" : ""}`;

  // 注意：所有 setState 都在 await 之後，避免 effect 內同步 setState（react-hooks/set-state-in-effect）
  const load = useCallback(async (url: string) => {
    try {
      const res = await fetch(url, { headers: { "x-admin-key": getAdminKey() } });
      if (res.ok) {
        setResp((await res.json()) as ApiResponse);
        setFetchError("");
      } else {
        setFetchError(res.status === 401 ? "登入已逾時，請重新整理頁面後再登入" : `後台 API 回應 ${res.status}`);
      }
    } catch (e) {
      console.error("Failed to load analytics", e);
      setFetchError("連線後台 API 失敗");
    } finally {
      setLoading(false);
    }
  }, []);

  const reload = () => {
    setLoading(true);
    setFetchError("");
    load(query(range, custom, true));
  };

  const changeRange = (r: RangeKey) => {
    if (r === "custom") {
      setRange("custom");
      if (!custom.start) setCustom({ start: resolvePeriod("7d").start, end: resolvePeriod("7d").end });
      return;
    }
    if (r === range) return;
    setRange(r);
    setLoading(true);
    setFetchError("");
    load(query(r, custom));
  };

  const applyCustom = () => {
    if (!custom.start || !custom.end || custom.start > custom.end) {
      setFetchError("自訂期間的開始日不可晚於結束日");
      return;
    }
    setLoading(true);
    setFetchError("");
    load(query("custom", custom));
  };

  useEffect(() => {
    // load 內的 setState 皆在 await 之後（非同步），此規則為誤判
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load("/api/admin/analytics/cutepoint?range=7d");
  }, [load]);

  // 短影音 API 資料：切換分頁時重新讀取（在 24H 分頁同步後，其他分頁看得到最新值）
  const [reelStore, setReelStore] = useState<ReelStore>(emptyReelStore);
  const [reelError, setReelError] = useState("");
  const [reelNow, setReelNow] = useState(() => new Date());
  useEffect(() => {
    if (tab === 4) return;
    fetch("/api/admin/reels", { headers: { "x-admin-key": getAdminKey() }, cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        setReelStore(j.store);
        setReelNow(new Date());
        setReelError("");
      })
      .catch((e) => setReelError(`短影音 API 資料讀取失敗：${e.message}`));
  }, [tab]);

  const leads = useLeads(tab === 3 || tab === 5);

  // YouTube：與 FB／IG 分開讀取、分開呈現
  const youtube = useYouTube();
  const setYtNotice = youtube.setNotice;
  const [platform, setPlatform] = useState<View>("");
  useEffect(() => {
    const result = takeYouTubeResult();
    if (!result) return;
    // 從 Google 授權頁回來：直接打開連接狀態並顯示結果
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(4);
    setYtNotice(result);
  }, [setYtNotice]);

  const data = resp?.data ?? null;
  const apiStatus: ApiStatus = fetchError && !data ? "error" : resp?.status ?? "error";
  const period = data?.period ?? resp?.period ?? resolvePeriod(range, custom);
  const noData = !!data && data.totals.sessions === 0 && data.totals.users === 0 && data.totals.pageViews === 0;
  const v = (n: number) => (noData ? "—" : n.toLocaleString());

  const health = buildHealth(data, { apiStatus, lastSuccessAt: resp?.lastSuccessAt, csvLastImport: social.lastImportDate });
  const reelList = Object.values(reelStore.reels);
  const { rows, duplicates } = unify(reelList, social.posts);
  const posts = enrich(social.posts, rows);
  const periodPosts = posts.filter((p) => p.at.slice(0, 10) >= period.start && p.at.slice(0, 10) <= period.end);

  const issues = [...youtubeIssues(youtube), ...qualityIssues(reelStore, rows, duplicates, social.store, reelNow)];
  const setCategory: SetCategory = async (row, category) => {
    if (row.post) social.setCategory(row.post.key, category);
    if (!row.reel) return;
    const res = await fetch("/api/admin/reels", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": getAdminKey() },
      body: JSON.stringify({ action: "tags", id: row.reel.id, tags: { ...row.reel.tags, category } }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) setReelStore(j.store);
    else setReelError(j.error || "分類儲存失敗");
  };
  const weekly = smartWeekly({
    reels: reelList,
    issues: [...health, ...issues],
    site: data && !noData ? { sessions: data.totals.sessions, calcUsers: data.totals.calc.users, lineSessions: data.totals.line.sessions, inquiries: data.backendInquiries } : null,
    now: reelNow,
  });

  if (leads.loaded) weekly.sections.push(leadWeekly(cards(leads.store), postInfo(reelList), unreadPlatforms(leads.store), reelNow));

  const issuesCount = health.filter((h) => h.level !== "info").length + issues.filter((i) => i.level !== "info").length;

  const followers = followersByPlatform(social.store);
  const net = (x: "FB" | "IG") => (followers[x].net === null ? "未提供" : `${followers[x].net! > 0 ? "+" : ""}${followers[x].net}`);
  const review = reviewReels(posts, Object.values(social.store.episodes), today);

  const updatedAt = data ? new Date(data.fetchedAt).toLocaleString("zh-TW", { hour12: false, timeZone: TZ }) : null;

  return (
    <div className="w-full py-8 sm:py-12 bg-[#F3F4F6] min-h-screen flex-grow overflow-x-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-brand-border shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-12 h-12 shrink-0 overflow-hidden rounded-xl bg-white border border-brand-border p-1 flex items-center justify-center shadow-sm">
              <Image src="/assets/logo.png" alt="Logo" width={40} height={40} className="object-contain" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-brand-dark">GA 數據 — 萌點網站分析</h1>
              <p className="text-[11px] sm:text-xs text-brand-muted font-medium">
                資料來源：Google Analytics 4（台北時間，每小時更新一次）
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={reload}
              disabled={loading}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 shadow-sm transition-all disabled:opacity-50"
            >
              ⟳ 重新載入
            </button>
            <Link
              href="/admin"
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 shadow-sm transition-all"
            >
              ← 回詢價管理
            </Link>
          </div>
        </div>

        <div role="tablist" aria-label="分析後台分頁" className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1 bg-white p-2 rounded-2xl border border-brand-border shadow-sm">
          {TABS.map((t, i) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === i}
              onClick={() => setTab(i)}
              className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-extrabold ${tab === i ? "bg-brand-dark text-white" : "text-brand-muted hover:bg-gray-50"}`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* 日期選擇 + 數據狀態 */}
        <div className="space-y-3" hidden={tab >= 4}>
          <div className="bg-white p-2 rounded-2xl border border-brand-border shadow-sm inline-flex flex-wrap gap-1">
            {RANGE_OPTIONS.map((o) => (
              <button
                key={o.key}
                onClick={() => changeRange(o.key)}
                disabled={loading}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-60 ${
                  range === o.key ? "bg-brand-orange text-white shadow-sm" : "text-brand-muted hover:bg-gray-50"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          {range === "custom" && (
            <div className="flex flex-wrap items-end gap-2 text-[11px] font-bold text-brand-muted">
              <label className="space-y-1">
                開始日
                <input type="date" max={today} value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} className="block border border-brand-border rounded-lg px-2 py-1.5 text-xs bg-white" />
              </label>
              <label className="space-y-1">
                結束日
                <input type="date" max={today} value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} className="block border border-brand-border rounded-lg px-2 py-1.5 text-xs bg-white" />
              </label>
              <button onClick={applyCustom} disabled={loading} className="px-4 py-2 rounded-xl text-xs font-bold bg-brand-orange text-white shadow-sm disabled:opacity-60">
                套用
              </button>
            </div>
          )}
          <p className="text-[11px] sm:text-xs font-semibold text-brand-muted leading-relaxed" aria-live="polite">
            <span className={apiStatus === "ok" ? "text-emerald-700" : apiStatus === "stale" ? "text-amber-700" : "text-rose-700"}>
              ● 數據狀態：{loading ? "載入中" : noData ? "尚無資料" : STATUS_TEXT[apiStatus]}
            </span>
            ｜統計日期：{fmtRange(period.start, period.end)}（{period.days} 天，台北時間
            {period.provisional ? "，含今天，今日數據暫定" : ""}）
            {updatedAt && `｜更新：${updatedAt}`}
            {issuesCount > 0 && (
              <button type="button" onClick={() => setTab(3)} className="ml-2 text-amber-700 underline">
                ⚠ {issuesCount} 項數據提醒
              </button>
            )}
          </p>
          {reelError && <p role="alert" className="text-xs font-bold text-rose-700">{reelError}</p>}
          {fetchError && (
            <p role="alert" className="text-xs font-bold text-rose-700">
              {fetchError}
            </p>
          )}
        </div>

        <div role="tabpanel" hidden={tab !== 0} className="space-y-6">
        <div className="bg-white rounded-3xl border border-brand-orange/40 shadow-sm p-5 sm:p-6 text-xs font-semibold text-brand-dark">
          <h3 className="text-sm font-black">本週最重要的改善行動</h3>
          <ol className="list-decimal pl-5 mt-2 space-y-1">{weekly.actions.map((x) => <li key={x}>{x}</li>)}</ol>
        </div>
        {/* ===== 1. 本週經營摘要 ===== */}
        <Section n="overview" title="經營總覽" sub={`${period.label}，與上一期同長度比較`}>
          {resp?.stale && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold px-5 py-3 rounded-2xl">
              ⚠️ 目前無法連線 GA4，以下顯示的是上次成功取得的資料
              {resp.lastSuccessAt ? `（${new Date(resp.lastSuccessAt).toLocaleString("zh-TW", { hour12: false, timeZone: TZ })}）` : ""}。
            </div>
          )}
          {loading ? (
            <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-16 text-center text-xs text-gray-400">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-orange mx-auto mb-4" />
              正在載入 GA 數據...
            </div>
          ) : resp && !resp.configured ? (
            <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-10 sm:p-16 text-center space-y-3">
              <span className="text-4xl block">📊</span>
              <h3 className="text-base font-black text-brand-dark">GA 數據尚未設定</h3>
              <p className="text-xs text-brand-muted font-semibold">請在 Vercel 專案設定以下環境變數後重新部署：</p>
              <div className="flex flex-wrap justify-center gap-2">
                {(resp.missingEnv?.length ? resp.missingEnv : ["GA4_PROPERTY_ID_CUTEPOINT", "GOOGLE_ANALYTICS_CLIENT_EMAIL", "GOOGLE_ANALYTICS_PRIVATE_KEY"]).map((k) => (
                  <code key={k} className="font-mono text-[11px] bg-red-50 border border-red-200 text-red-700 rounded px-2 py-1 break-all">
                    {k}
                  </code>
                ))}
              </div>
              <p className="text-[11px] text-gray-400 font-semibold">另外前台追蹤需設定 NEXT_PUBLIC_GA_ID_CUTEPOINT。</p>
            </div>
          ) : !data ? (
            <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-10 sm:p-16 text-center space-y-3">
              <span className="text-4xl block">😿</span>
              <h3 className="text-base font-black text-brand-dark">GA4 更新失敗，沒有可用的快取資料</h3>
              <p className="text-xs text-brand-muted font-semibold">這不代表流量是 0。請稍後重新載入；持續失敗請展開下方「數據檢查」。</p>
              <button onClick={reload} className="px-5 py-2.5 rounded-full text-xs font-bold bg-brand-orange hover:bg-brand-orange-hover text-white shadow-sm transition-all">
                重新載入
              </button>
            </div>
          ) : (
            <>
              {noData && (
                <div className="bg-sky-50 border border-sky-200 text-sky-800 text-xs font-bold px-5 py-3 rounded-2xl">
                  此期間 GA4 還沒有任何資料（可能是尚在處理或確實沒有流量），以下以「—」表示，不是 0。
                </div>
              )}
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                <StatCard label="網站使用者" value={v(data.totals.users)} accent="text-blue-600" icon="👥" delta={<Delta cur={data.totals.users} prev={data.prev.users} />} />
                <StatCard label="網站瀏覽量" value={v(data.totals.pageViews)} accent="text-emerald-600" icon="👀" delta={<Delta cur={data.totals.pageViews} prev={data.prev.pageViews} />} />
                <StatCard label="不重複試算人數" value={data.totals.calc.events === 0 && data.funnel.calcPageSessions > 0 ? "未取得" : v(data.totals.calc.users)} accent="text-purple-600" icon="🧮" hint="有至少一次試算的使用者；試算總次數在「更多指標」" delta={<Delta cur={data.totals.calc.users} prev={data.prev.calc.users} />} />
                <StatCard label="LINE 點擊" value={v(data.totals.line.events)} accent="text-green-600" icon="💬" hint="點擊不等於實際詢問" delta={<Delta cur={data.totals.line.events} prev={data.prev.line.events} />} />
                <StatCard
                  label="正式詢價單"
                  value={data.backendInquiries === null ? "未取得" : data.backendInquiries.toLocaleString()}
                  accent="text-brand-orange"
                  icon="📮"
                  hint="後端確認成功建立的詢價單（台北日期）"
                  delta={data.backendInquiries !== null && data.prevBackendInquiries != null ? <Delta cur={data.backendInquiries} prev={data.prevBackendInquiries} /> : "上期無法比較"}
                />
                <StatCard label="GA4 詢價事件（參考）" value={v(data.totals.inquiry.events)} accent="text-rose-600" icon="📡" hint="瀏覽器送出的 submit_inquiry 事件，可能被攔截或含測試" delta={<Delta cur={data.totals.inquiry.events} prev={data.prev.inquiry.events} />} />
              </div>

              <details className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6">
                <summary className="text-sm font-extrabold text-brand-dark cursor-pointer">展開詳細數據：商業轉換與流量來源</summary>
                <div className="mt-4 space-y-5">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <StatCard label="今日使用者" value={data.todayUsers.toLocaleString()} accent="text-brand-dark" icon="👤" hint="今天（暫定）" />
                    <StatCard label="工作階段" value={v(data.totals.sessions)} accent="text-indigo-600" icon="🚪" />
                    <StatCard
                      label="試算總次數"
                      value={v(data.totals.calc.events)}
                      accent="text-purple-600"
                      icon="🔢"
                      hint="同一人改規格會重複計次"
                      delta={data.totals.calc.users ? `平均每人 ${(data.totals.calc.events / data.totals.calc.users).toFixed(1)} 次` : undefined}
                    />
                  </div>

                  <div>
                    <h3 className="text-xs font-black text-brand-dark mb-2">商業轉換（各項分開統計，單位：工作階段）</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-center">
                      {[
                        ["進站", data.funnel.sessions],
                        ["看過商品／作品", data.funnel.productSessions],
                        ["進入試算頁", data.funnel.calcPageSessions],
                        ["有效試算", data.funnel.calcSessions],
                        ["LINE 點擊", data.funnel.lineSessions],
                        ["GA4 詢價事件", data.funnel.inquirySessions],
                      ].map(([label, n]) => (
                        <div key={label as string} className="rounded-2xl bg-gray-50 border border-gray-200 p-3">
                          <div className="text-[10px] font-bold text-brand-muted">{label}</div>
                          <div className="text-lg font-black text-brand-dark">{noData ? "—" : (n as number).toLocaleString()}</div>
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] font-semibold text-brand-muted mt-2 leading-relaxed">
                      各項是同一期間分別統計的工作階段數，不是同一批訪客依序完成的漏斗。正式詢價以後端詢價單為準。點 LINE 不等於實際詢問；實際詢問與成交請看 CRM。
                    </p>
                  </div>

                  <RankList title="流量來源分類（工作階段）" icon="🧭" rows={data.channels.map((c) => ({ label: c.label, value: c.sessions }))} emptyText="尚無來源資料" />
                </div>
              </details>
            </>
          )}
        </Section>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <StatCard label="FB 網站導流" value={data && !noData ? data.facebook.sessions.toLocaleString() : "—"} accent="text-indigo-600" icon="🔗" hint="GA4 工作階段" />
          <StatCard label="IG 網站導流" value={data && !noData ? data.instagram.sessions.toLocaleString() : "—"} accent="text-indigo-600" icon="🔗" hint="GA4 工作階段" />
          {(["FB", "IG"] as const).map((x) => (
            <StatCard
              key={x}
              label={`${x} 追蹤者`}
              value={followers[x].latest?.toLocaleString() ?? "未提供"}
              accent="text-blue-600"
              icon="🫶"
              delta={followers[x].latestDate ? `資料日期 ${followers[x].latestDate}` : "匯入含追蹤者欄的 CSV"}
            />
          ))}
          <StatCard
            label="淨增粉數（FB／IG）"
            value={`${net("FB")}／${net("IG")}`}
            accent="text-emerald-600"
            icon="📈"
            hint="已匯入資料中最早到最新一次追蹤者數的差"
          />
        </div>
        <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 space-y-2 text-xs font-semibold text-brand-dark">
          <h3 className="text-sm font-extrabold">🏆 近 14 天表現較佳的短影音</h3>
          {review.best.map((x) => <p key={x}>{x}</p>)}
          <div className="pt-2 space-y-1" aria-label="資料完整性">
            {(["FB", "IG"] as const).map((x) => {
              const rows = periodPosts.filter((p) => p.platform === x && p.format === "Reel");
              const c = coverage(rows);
              return (
                <p key={x} className={rows.length && c.every((i) => i.have === rows.length) ? "text-emerald-700" : "text-amber-700"}>
                  {x} 本期 Reels：{rows.length ? `${rows.length} 支｜有資料 ${c.map((i) => `${i.label} ${i.have}/${rows.length}`).join("、")}` : "尚無已匯入資料"}
                </p>
              );
            })}
            <p className={data && data.totals.calc.events > 0 ? "text-emerald-700" : "text-amber-700"}>
              有效試算：{!data || noData ? "未取得" : data.totals.calc.events > 0 ? `已收到（${data.totals.calc.users} 人）` : "本期沒有收到試算事件"}
            </p>
          </div>
          <p className="text-[11px] text-brand-muted pt-2">
            資料完整性：GA4 {STATUS_TEXT[apiStatus]}｜貼文資料日期 {social.lastImportDate ?? "尚未匯入"}
            {data?.period.provisional ? "｜今天的數據尚未完整" : ""}
          </p>
          <SyncStatus api={social} />
        </div>

        </div>

        <div role="tabpanel" hidden={tab !== 1} className="space-y-6">
        <Section n="shorts" title="平台成效" sub="各平台原始數據分開呈現，不加總；FB／IG 以 API 為主、CSV 為備援">
          <PlatformSwitch value={platform} onChange={setPlatform} />
          {platform !== "YT" && <UnifiedList rows={rows} period={period} setCategory={setCategory} now={reelNow} platform={platform} />}
          {(platform === "" || platform === "YT") && <YouTubeList api={youtube} period={period} />}
          <details className="bg-white rounded-3xl border border-brand-border shadow-sm">
            <summary className="px-5 py-3 text-xs font-extrabold text-brand-dark cursor-pointer">CSV 匯入（歷史資料／備援）</summary>
            <div className="p-2 sm:p-3"><SocialImport api={social} /></div>
          </details>
          <details className="bg-white rounded-3xl border border-brand-border shadow-sm">
            <summary className="px-5 py-3 text-xs font-extrabold text-brand-dark cursor-pointer">展開詳細數據（平台比較、CSV 排行）</summary>
            <div className="p-2 sm:p-3 space-y-3">
              <PlatformCompare a={data} api={social} period={period} />
              <TopPosts a={data} api={social} period={period} />
            </div>
          </details>
        </Section>
        <Section n="best-time" title="最佳發文時間" sub="依小時、星期、格式比較觸及率；樣本少時僅供參考">
          <BestTime api={social} />
        </Section>
        </div>

        <div role="tabpanel" hidden={tab !== 2} className="space-y-6">
        <Section n="bird" title="影片系列分析" sub="鳥事四起／鳥有歪理／3D商品影片，依系列與集數整理">
          <SeriesPanel rows={rows} setCategory={setCategory} now={reelNow} />
          <h3 className="text-sm font-black text-brand-dark pt-2">跨平台作品對照（Facebook／Instagram／YouTube）</h3>
          <WorksPanel rows={rows} api={youtube} />
          <PostHelper />
          <details className="bg-white rounded-3xl border border-brand-border shadow-sm">
            <summary className="px-5 py-3 text-xs font-extrabold text-brand-muted cursor-pointer">進階：手動產生 UTM 網址</summary>
            <div className="p-2 sm:p-3">
              <UtmBuilder />
            </div>
          </details>
          <details className="bg-white rounded-3xl border border-brand-border shadow-sm">
            <summary className="px-5 py-3 text-xs font-extrabold text-brand-dark cursor-pointer">鳥事四起集數導流與集數紀錄</summary>
            <div className="p-2 sm:p-3 space-y-3">
              <EpisodePanel a={data} api={social} />
              <EpisodeRecords api={social} />
            </div>
          </details>
        </Section>
        </div>

        <div role="tabpanel" hidden={tab !== 4}>
          {tab === 4 && (
            <div className="space-y-4">
              <YouTubeConnection api={youtube} />
              <PlatformSwitch value={platform} onChange={setPlatform} />
              {(platform === "" || platform === "YT") && <YouTubeTracker api={youtube} />}
              {platform !== "YT" && <ReelTracker platform={platform} />}
              {platform !== "YT" && <Experiments store={reelStore} social={social} />}
            </div>
          )}
        </div>

        <div role="tabpanel" hidden={tab !== 5}>
          {tab === 5 && <Leads api={leads} reels={reelList} />}
        </div>

        <div role="tabpanel" hidden={tab !== 6}>
          {tab === 6 && <MarketRoom episodes={data?.episodes ?? null} episodePeriod={fmtRange(period.start, period.end)} />}
        </div>

        <div role="tabpanel" hidden={tab !== 3} className="space-y-6">
        <Section n="issues" title="數據檢查" sub="異常資料不列入排行">
          <IssueList issues={issues} />
          <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6">
            <h3 className="text-xs font-black text-brand-dark mb-2">網站與追蹤（GA4／詢價／UTM）</h3>
            <HealthList issues={health} />
          </div>
        </Section>

        <Section n="advice" title="每週改善建議" sub="規則自動產生；資料不足會直接說明">
          <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 text-xs font-semibold text-brand-dark space-y-3">
            {weekly.sections.map((x) => (
              <div key={x.title}>
                <p className="font-black">{x.title}</p>
                <ul className="list-disc pl-5">{x.lines.map((l) => <li key={l}>{l}</li>)}</ul>
              </div>
            ))}
            <button
              type="button"
              className="px-4 py-2 rounded-xl font-bold bg-white hover:bg-gray-50 border border-gray-300"
              onClick={() => navigator.clipboard?.writeText(smartText(weekly, today)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500); })}
            >
              {copied ? "✓ 已複製" : "複製本週建議"}
            </button>
          </div>
        </Section>

        {/* ===== 進階與原始數據（預設收合）===== */}
        <details className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6">
          <summary className="text-sm font-extrabold text-brand-dark cursor-pointer">進階分析與原始數據</summary>
          {data && (
            <div className="mt-4 space-y-6">
              <SourceSection name="Facebook" short="FB" icon="📣" s={data.facebook} />
              <SourceSection name="Instagram" short="IG" icon="📸" s={data.instagram} />
              <h3 className="text-sm font-black text-brand-dark pt-2">🌐 全站數據</h3>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                <RankList title="熱門頁面 Top 5" icon="🔥" rows={data.topPages.map((p) => ({ label: p.path, value: p.views }))} emptyText="尚無頁面瀏覽數據" />
                <RankList
                  title="事件排行 Top 10"
                  icon="🏆"
                  rows={data.topEvents.map((e) => ({ label: eventLabels[e.name] ? `${eventLabels[e.name]}（${e.name}）` : e.name, value: e.count }))}
                  emptyText="尚無事件數據"
                />
                <RankList title="原始流量來源 Top 5（GA4 sessionSource）" icon="🚏" rows={data.sources.map((s) => ({ label: s.source, value: s.sessions }))} emptyText="尚無流量來源數據" />
                <div className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6 min-w-0">
                  <h3 className="text-sm font-extrabold text-brand-dark mb-4 flex items-center gap-1.5">
                    <span>📈</span> 每日趨勢
                  </h3>
                  <div className="overflow-x-auto -mx-1 px-1">
                    <div className="flex items-end gap-2 h-40" style={{ minWidth: `${Math.max(data.trend.length * 36, 280)}px` }}>
                      {(() => {
                        const max = Math.max(...data.trend.map((t) => t.views ?? 0), 1);
                        return data.trend.map((t) => {
                          const prov = data.period.provisional && t.date === today.replace(/-/g, "");
                          if (t.views === null || t.users === null) {
                            return (
                              <div key={t.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end min-w-[28px]" title={`${formatGaDate(t.date)}：沒有資料`}>
                                <span className="text-[9px] font-bold text-gray-400">—</span>
                                <span className="text-[9px] font-bold text-gray-400 whitespace-nowrap">{formatGaDate(t.date)}</span>
                              </div>
                            );
                          }
                          return (
                            <div key={t.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end min-w-[28px]" title={`${formatGaDate(t.date)}：${t.views.toLocaleString()} 瀏覽 / ${t.users.toLocaleString()} 使用者${prov ? "（暫定）" : ""}`}>
                              <span className="text-[9px] font-bold text-brand-muted">{t.views.toLocaleString()}</span>
                              <div className={`w-full max-w-10 rounded-t-lg ${prov ? "bg-brand-orange/30 border border-dashed border-brand-orange" : "bg-brand-orange/70"}`} style={{ height: `${Math.max((t.views / max) * 100, 3)}%` }} />
                              <span className="text-[9px] font-bold text-gray-400 whitespace-nowrap">{formatGaDate(t.date)}{prov ? "*" : ""}</span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                  <p className="text-[10px] text-brand-muted font-semibold mt-3 text-center">柱高＝每日瀏覽量；— 表示沒有資料（不是 0）；* 為今日暫定</p>
                </div>
              </div>
            </div>
          )}
          {!data && <p className="mt-3 text-xs text-gray-400 font-semibold">GA4 資料取得後才會顯示。</p>}
        </details>

        {/* ===== 數據檢查 ===== */}
        <details id="data-check" open className="bg-white rounded-3xl border border-brand-border shadow-sm p-5 sm:p-6">
          <summary className="text-sm font-extrabold text-brand-dark cursor-pointer">
            數據檢查{issuesCount > 0 ? `（${issuesCount} 項提醒）` : ""}
          </summary>
          <div className="mt-4 space-y-5">
            <button type="button" onClick={social.download} className="px-4 py-2 rounded-xl text-xs font-bold border border-gray-300 bg-white">
              下載社群資料備份
            </button>
            {resp?.error && (
              <p className="text-[11px] font-mono text-rose-700 break-all">GA4 錯誤訊息：{resp.error}</p>
            )}
            {data && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs font-semibold text-brand-dark">
                <div className="space-y-1">
                  <h4 className="font-black">UTM 品質（FB／IG 導入）</h4>
                  <p>社群導入工作階段：{data.utmQuality.socialSessions}</p>
                  <p>未標記活動（utm_campaign）：{data.utmQuality.noCampaign}</p>
                  <p>未標記貼文（utm_content，個人檔案連結不計）：{data.utmQuality.noContent}</p>
                  {data.utmQuality.campaigns.length > 0 && (
                    <p className="text-brand-muted">活動：{data.utmQuality.campaigns.map((c) => `${c.name}（${c.sessions}）`).join("、")}</p>
                  )}
                  {data.utmQuality.oddMedium.length > 0 && (
                    <p className="text-amber-700">非慣用 medium：{data.utmQuality.oddMedium.map((c) => `${c.label}（${c.sessions}）`).join("、")}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <h4 className="font-black">資料範圍</h4>
                  <p>GA4 資源時區：{data.timeZone ?? "未取得"}（要求 {TZ}）</p>
                  <p>GA4 回傳日期數：{data.trendGaDays}／預期 {data.period.days}（沒有資料的日子不補 0）</p>
                  <p>所有網域工作階段（只有正式網域計入指標）：{data.hosts.length ? data.hosts.map((h) => `${h.host}（${h.sessions}）`).join("、") : "未取得"}</p>
                  <p>已排除 /admin：{data.adminTraffic ? `${data.adminTraffic.views} 次瀏覽／${data.adminTraffic.sessions} 個工作階段` : "未取得"}（原始資料仍在 GA4）</p>
                  <p>GA4 詢價事件 {data.totals.inquiry.events}／後端詢價單 {data.backendInquiries === null ? "未取得" : data.backendInquiries}</p>
                </div>
              </div>
            )}
            {social.store.imports.length > 0 && (
              <div className="text-[11px] font-semibold text-brand-muted">
                <h4 className="font-black text-brand-dark text-xs mb-1">最近的 CSV 匯入</h4>
                <ul className="space-y-0.5">
                  {[...social.store.imports].reverse().slice(0, 5).map((i) => (
                    <li key={i.at}>
                      {new Date(i.at).toLocaleString("zh-TW", { hour12: false, timeZone: TZ })}｜{i.file}｜資料日期 {i.dataDate}｜新增 {i.added}／合併 {i.merged}／略過 {i.invalid}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {periodPosts.length === 0 && social.posts.length > 0 && (
              <p className="text-[11px] font-semibold text-brand-muted">本期沒有發布任何已匯入的貼文。</p>
            )}
          </div>
        </details>
        </div>

      </div>
    </div>
  );
}

// /admin/analytics — 只有通過後台密碼驗證（admin）才能看到內容
export default function AdminAnalyticsPage() {
  return (
    <AdminGate>
      <AnalyticsPanel />
    </AdminGate>
  );
}
