import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { isTestInquiry } from "@/lib/analytics";
import { fetchCutepointAnalytics, gaConfigured, missingGaEnv } from "@/lib/ga4";
import { resolvePeriod, taipeiDate, weeklyPeriod, type ApiStatus, type CutepointAnalytics } from "@/lib/socialAnalytics";
import { readInquiries } from "@/app/api/inquiries/route";

// GA 數據 API — 萌點 / Cutepoint
// 權限：需通過後台密碼驗證（x-admin-key）
// 參數：?range=today|7d|30d|custom（預設 7d）；custom 需帶 &start=yyyy-mm-dd&end=yyyy-mm-dd；
//       7d／30d 只含完整日；?range=weekly 取「最近 7 個完整日」（週報用）；&refresh=1 要求跳過快取（至少間隔 2 分鐘）
// 快取：server memory，依「實際起訖日期」各 1 小時；GA4 失敗時回傳舊快取（status: "stale"，附上次成功時間）
// 狀態：ok／stale／error／not_configured；provisional = 期間含今天（數據暫定）
// 注意：失敗時絕不回傳 0 當成數據，data 一律為 null 或上次成功的資料

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 小時
const MIN_REFRESH_MS = 2 * 60 * 1000;

const cache = new Map<string, { data: CutepointAnalytics; cachedAt: number }>();

// 後端「確認成功建立」的詢價單數（以台北日曆日計，不含測試單）；讀不到或在 Vercel 未設定持久儲存 → null
async function backendInquiryCount(start: string, end: string): Promise<number | null> {
  if (process.env.VERCEL && !process.env.PRIVATE_BLOB_READ_WRITE_TOKEN && !process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const all = await readInquiries();
    return all.filter((q) => {
      if (isTestInquiry(q.clientName)) return false;
      const t = new Date(q.createdAt);
      if (Number.isNaN(t.getTime())) return false;
      const d = taipeiDate(t);
      return d >= start && d <= end;
    }).length;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  if (!isAuthed(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = new URL(request.url).searchParams;
  const rangeParam = sp.get("range");
  const period =
    rangeParam === "weekly"
      ? weeklyPeriod()
      : resolvePeriod(rangeParam, { start: sp.get("start"), end: sp.get("end") });
  const base = { range: period.key, period, provisional: period.provisional };

  // 未設定 GA 環境變數：回報尚未設定 + 缺少的變數名稱（不含任何值）
  if (!gaConfigured()) {
    const status: ApiStatus = "not_configured";
    return NextResponse.json({ ...base, configured: false, status, stale: false, missingEnv: missingGaEnv(), data: null });
  }

  const key = `${period.start}_${period.end}`;
  const hit = cache.get(key);
  const now = Date.now();
  const forceRefresh = sp.get("refresh") === "1" && hit && now - hit.cachedAt > MIN_REFRESH_MS;

  // 詢價單是主要指標：每次直接讀後端，不跟著 GA4 快取
  const [backend, prevBackend] = await Promise.all([
    backendInquiryCount(period.start, period.end),
    backendInquiryCount(period.prevStart, period.prevEnd),
  ]);
  const withInquiries = (d: CutepointAnalytics) => ({ ...d, backendInquiries: backend, prevBackendInquiries: prevBackend });

  // 快取仍新鮮 → 直接回傳
  if (hit && now - hit.cachedAt < CACHE_TTL_MS && !forceRefresh) {
    const status: ApiStatus = "ok";
    return NextResponse.json({
      ...base,
      configured: true,
      status,
      stale: false,
      cached: true,
      lastSuccessAt: new Date(hit.cachedAt).toISOString(),
      data: withInquiries(hit.data),
    });
  }

  try {
    const data = await fetchCutepointAnalytics(period, backend);
    cache.set(key, { data, cachedAt: now });
    const status: ApiStatus = "ok";
    return NextResponse.json({
      ...base,
      configured: true,
      status,
      stale: false,
      lastSuccessAt: data.fetchedAt,
      data: withInquiries(data),
    });
  } catch (e) {
    // 只記錄訊息，避免把憑證內容寫進 log
    const msg = e instanceof Error ? e.message.slice(0, 300) : "unknown error";
    console.error("GA4 fetch failed:", msg);
    // 有舊快取 → 回傳舊快取並標記 stale（附上次成功時間）
    if (hit) {
      const status: ApiStatus = "stale";
      return NextResponse.json({
        ...base,
        configured: true,
        status,
        stale: true,
        lastSuccessAt: new Date(hit.cachedAt).toISOString(),
        error: msg,
        data: withInquiries(hit.data),
      });
    }
    // 無快取 → data: null，前端顯示「更新失敗」，不可顯示 0
    const status: ApiStatus = "error";
    return NextResponse.json({ ...base, configured: true, status, stale: false, data: null, error: msg });
  }
}
