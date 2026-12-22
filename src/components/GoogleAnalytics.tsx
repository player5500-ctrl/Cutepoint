"use client";

import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { GA_ID, safeTrackPageView } from "@/lib/analytics";

// 路由變化時送 pageview（App Router SPA 導頁不會重新載入頁面）
function PageViewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    const qs = searchParams?.toString();
    safeTrackPageView(pathname + (qs ? `?${qs}` : ""));
  }, [pathname, searchParams]);

  return null;
}

export function GoogleAnalytics() {
  // 未設定 GA ID → 完全不載入（server/client 一致，無 hydration mismatch）。
  if (!GA_ID) return null;
  // 開發模式（next dev）完全不載入 GA，避免測試數據進正式 GA4 資源。
  if (process.env.NODE_ENV !== "production") return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          window.gtag = gtag;
          var h = (window.location.hostname || '').toLowerCase();
          // 開發用主機（localhost / .local / 私有網段 IP）不初始化、不送正式數據
          var isDevHost =
            h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' ||
            h.endsWith('.local') || h.endsWith('.localhost') ||
            (h.endsWith('.vercel.app') && h !== 'cutepoint.vercel.app') || // Vercel 測試版網址不送
            /^10\\./.test(h) || /^192\\.168\\./.test(h) ||
            /^172\\.(1[6-9]|2[0-9]|3[01])\\./.test(h);
          if (!isDevHost) {
            gtag('js', new Date());
            // 內部測試流量標記：用 ?internal=1 開啟過的瀏覽器會帶 traffic_type=internal（?internal=0 取消）。
            // 只是「貼標籤」；GA4 端的「內部流量」資料篩選器要先用測試模式驗證，不會自動排除。
            var internal = false;
            try {
              if (window.location.search.indexOf('internal=1') > -1) localStorage.setItem('cp_internal', '1');
              if (window.location.search.indexOf('internal=0') > -1) localStorage.removeItem('cp_internal');
              internal = localStorage.getItem('cp_internal') === '1';
            } catch (e) {}
            // send_page_view: false —— 首次與後續 pageview 一律交由 PageViewTracker 送，避免重複
            var cfg = { send_page_view: false };
            if (internal) cfg.traffic_type = 'internal';
            gtag('config', '${GA_ID}', cfg);
          }
        `}
      </Script>
      <Suspense fallback={null}>
        <PageViewTracker />
      </Suspense>
    </>
  );
}

export default GoogleAnalytics;
