// GA／社群分析的純函式檢查。執行：npm run check:analytics（需 Node 22.6 以上）
// 專案原本沒有測試框架，這裡只用 Node 內建 assert，不新增套件。
import assert from "node:assert/strict";
import {
  buildEpisodes,
  buildHealth,
  buildInsights,
  buildSocial,
  buildTotals,
  buildUtmQuality,
  buildUtmUrl,
  buildWeeklyReport,
  classifyChannel,
  composePost,
  detectActivity,
  stripOwnLinks,
  UNKNOWN_EPISODE,
  emptyStore,
  extractEpisode,
  fillTrend,
  followersByPlatform,
  groupStat,
  isFacebookSource,
  isInstagramSource,
  isMature,
  latestPosts,
  mergeImport,
  parseCsvText,
  parsePostTime,
  parseSocialCsv,
  pctChange,
  rate,
  resolvePeriod,
  taipeiDate,
  weeklyPeriod,
} from "../src/lib/socialAnalytics.ts";

let passed = 0;
const t = (name, fn) => {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error(`✗ ${name}\n  ${e.message}`);
    process.exitCode = 1;
  }
};

// ---------- 日期（台灣時區）----------
t("近 7 天 = 最近 7 個完整日（不含今天），與前 7 個完整日比較", () => {
  const p = resolvePeriod("7d", undefined, new Date("2026-12-16T08:00:00Z")); // 台北 12/16 16:00
  assert.equal(p.start, "2026-12-09");
  assert.equal(p.end, "2026-12-15");
  assert.equal(p.days, 7);
  assert.equal(p.prevStart, "2026-12-02");
  assert.equal(p.prevEnd, "2026-12-08");
  assert.equal(p.provisional, false);
});
t("近 30 天 = 30 個日曆日", () => {
  const p = resolvePeriod("30d", undefined, new Date("2026-12-16T08:00:00Z"));
  assert.equal(p.days, 30);
  assert.equal(p.start, "2026-11-16");
  assert.equal(p.end, "2026-12-15");
});
t("台北跨日：UTC 17:00 已是台北隔天", () => {
  assert.equal(taipeiDate(new Date("2026-12-15T17:00:00Z")), "2026-12-16");
  assert.equal(taipeiDate(new Date("2026-12-16T15:59:59Z")), "2026-12-16");
  assert.equal(taipeiDate(new Date("2026-12-16T16:00:00Z")), "2026-12-17");
});
t("週報期間：最近 7 個完整日，比較期間 14～8 天前", () => {
  const p = weeklyPeriod(new Date("2026-12-16T08:00:00Z"));
  assert.deepEqual([p.start, p.end, p.prevStart, p.prevEnd], ["2026-12-09", "2026-12-15", "2026-12-02", "2026-12-08"]);
  assert.equal(p.provisional, false);
});
t("自訂期間：結束日不可超過今天、開始日不可晚於結束日、最長 366 天", () => {
  const now = new Date("2026-12-16T08:00:00Z");
  assert.equal(resolvePeriod("custom", { start: "2026-12-01", end: "2027-01-01" }, now).end, "2026-12-16");
  assert.equal(resolvePeriod("custom", { start: "2026-12-20", end: "2026-12-10" }, now).start, "2026-12-10");
  assert.ok(resolvePeriod("custom", { start: "2020-01-01", end: "2026-12-10" }, now).days <= 366);
  assert.equal(resolvePeriod("custom", { start: "bad", end: "2026-12-10" }, now).key, "7d"); // 無效 → 預設近 7 天
});
t("補齊趨勢日期；GA4 回傳的日期數另外保留（檢查日期範圍用）", () => {
  const rep = { rows: [{ dimensionValues: [{ value: "20261210" }], metricValues: [{ value: "3" }, { value: "9" }] }] };
  const f = fillTrend(rep, "2026-12-10", "2026-12-12");
  assert.equal(f.rows.length, 3);
  assert.equal(f.gaDays, 1);
  assert.deepEqual(f.rows[1], { date: "20261211", users: null, views: null }); // 缺資料不是 0
});

// ---------- 比例 ----------
t("分母為 0 → null（不是 0%）；真實 0 → 0", () => {
  assert.equal(rate(0, 0), null);
  assert.equal(rate(0, 10), 0);
  assert.equal(rate(1, 3), 33.3);
  assert.equal(pctChange(5, 0), null);
  assert.equal(pctChange(12, 10), 20);
});

// ---------- 來源分類 ----------
t("來源辨識", () => {
  assert.ok(isFacebookSource("l.facebook.com") && isFacebookSource("m.facebook.com") && isFacebookSource("fb"));
  assert.ok(isInstagramSource("l.instagram.com") && isInstagramSource("ig"));
  assert.ok(!isFacebookSource("(direct)") && !isInstagramSource("google"));
  const c = classifyChannel;
  assert.equal(c("facebook", "social"), "facebook");
  assert.equal(c("l.instagram.com", "referral"), "instagram");
  assert.equal(c("line", "social"), "line");
  assert.equal(c("google", "organic"), "google_organic");
  assert.equal(c("(direct)", "(none)"), "direct");
  assert.equal(c("some.blog", "referral"), "referral");
  assert.equal(c("newsletter", "cpc"), "paid");
  assert.equal(c("bing", "organic"), "other"); // 不強制歸類
  assert.equal(c("(not set)", "(not set)"), "other");
});

// ---------- 集數 ----------
t("集數辨識；認不出來回傳 null", () => {
  assert.equal(extractEpisode("ep05_reel"), "EP05");
  assert.equal(extractEpisode("EP.5"), "EP05");
  assert.equal(extractEpisode("鳥事四起 第12集"), "EP12");
  assert.equal(extractEpisode("step5"), null);
  assert.equal(extractEpisode("bio", "(not set)"), null);
  assert.equal(extractEpisode(undefined, "EP101 彩蛋"), "EP101");
});

// ---------- UTM ----------
t("一鍵 UTM：與規格範例完全一致", () => {
  assert.equal(
    buildUtmUrl({ platform: "facebook", activity: "bird_drama", code: "EP05" }).url,
    "https://cutepoint.vercel.app/?utm_source=facebook&utm_medium=social&utm_campaign=bird_drama&utm_content=ep05_reel"
  );
  assert.equal(
    buildUtmUrl({ platform: "instagram", activity: "bird_drama", code: "EP05" }).url,
    "https://cutepoint.vercel.app/?utm_source=instagram&utm_medium=social&utm_campaign=bird_drama&utm_content=ep05_reel"
  );
});
t("UTM：保留既有參數、取代舊 UTM、處理編碼與重複後綴", () => {
  const r = buildUtmUrl({
    base: "https://cutepoint.vercel.app/calculator?type=Q%E7%89%88&utm_source=old&UTM_campaign=old2",
    platform: "facebook",
    activity: "pet_figure",
    code: "Cat 01_post",
  });
  const u = new URL(r.url);
  assert.equal(u.searchParams.get("type"), "Q版");
  assert.equal(u.searchParams.getAll("utm_source").length, 1);
  assert.equal(u.searchParams.get("utm_source"), "facebook");
  assert.equal(u.searchParams.get("utm_campaign"), "pet_figure");
  assert.equal(u.searchParams.get("utm_content"), "cat_01_post"); // 不會變成 post_post
  assert.ok(![...u.searchParams.keys()].some((k) => k === "UTM_campaign"));
});
t("UTM：共用 Bio 網址不帶單一集；缺代號／壞網址回錯誤；IG 貼文內文提示", () => {
  const bio = buildUtmUrl({ platform: "instagram", activity: "bio" });
  assert.ok(bio.url.includes("utm_content=bio") && bio.note.includes("不會歸因"));
  assert.ok(buildUtmUrl({ platform: "facebook", activity: "bird_drama", code: "  " }).error);
  assert.ok(buildUtmUrl({ platform: "facebook", activity: "bird_drama", code: "EP1", base: "javascript:alert(1)" }).error);
  assert.ok(buildUtmUrl({ platform: "instagram", activity: "bird_drama", code: "EP1" }).note.includes("限時動態"));
});

// ---------- GA 報表組裝 ----------
const row = (dims, mets) => ({ dimensionValues: dims.map((value) => ({ value })), metricValues: mets.map((value) => ({ value: String(value) })) });

t("不重複試算人數與工作階段口徑的轉換率", () => {
  const totalsRep = { rows: [row([], [16, 126, 30])] };
  const eventsRep = {
    rows: [row(["calculate_price"], [40, 9, 11]), row(["click_line"], [2, 2, 2]), row(["submit_inquiry"], [0, 0, 0])],
  };
  const tt = buildTotals(totalsRep, eventsRep);
  assert.equal(tt.calc.events, 40);
  assert.equal(tt.calc.users, 9);
  assert.equal(tt.calc.sessions, 11);
  assert.equal(tt.users, 16);
  assert.equal(tt.inquiry.events, 0);
});
const sessionsRep = {
  rows: [
    row(["facebook", "social", "bird_drama", "ep05_reel"], [4]),
    row(["l.facebook.com", "referral", "(not set)", "(not set)"], [2]),
    row(["instagram", "social", "Bird_Drama", "ep05_reel"], [3]),
    row(["l.instagram.com", "referral", "(not set)", "(not set)"], [4]),
    row(["ig", "story", "birddrama", "(not set)"], [1]),
    row(["google", "organic", "(not set)", "(not set)"], [5]),
    row(["(direct)", "(none)", "(not set)", "(not set)"], [7]),
  ],
};
const eventsRep = {
  rows: [
    row(["facebook", "bird_drama", "ep05_reel", "calculate_price"], [6, 2]),
    row(["facebook", "bird_drama", "ep05_reel", "submit_inquiry"], [1, 1]),
    row(["instagram", "Bird_Drama", "ep05_reel", "click_line"], [2, 2]),
    row(["l.instagram.com", "(not set)", "(not set)", "calculate_price"], [3, 2]),
  ],
};
t("社群統計：事件次數與工作階段分開、轉換率分子分母同口徑", () => {
  const fb = buildSocial(sessionsRep, eventsRep, { rows: [] }, { rows: [] }, ["20261210"], isFacebookSource);
  assert.equal(fb.sessions, 6);
  assert.equal(fb.calculatePrice, 6);
  assert.equal(fb.calcSessions, 2);
  assert.equal(fb.inquirySessions, 1);
  assert.equal(fb.conversionRate, rate(1, 6));
  assert.equal(fb.topContents[0].episode, "EP05");
  const ig = buildSocial(sessionsRep, eventsRep, { rows: [] }, { rows: [] }, [], isInstagramSource);
  assert.equal(ig.sessions, 8);
  assert.equal(ig.calcSessions, 2);
  assert.equal(ig.conversionRate, 0); // 有流量但沒有詢價 = 真實 0
  const none = buildSocial({ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, [], isFacebookSource);
  assert.equal(none.conversionRate, null); // 沒有流量 = 無資料，不是 0%
});
t("來源分類與集數彙整", () => {
  const ch = Object.fromEntries(
    (rows => rows.map((r) => [r.key, r.sessions]))(
      // 動態 import 避免重複；直接用 classifyChannel 驗證加總
      [...sessionsRep.rows].map((r) => ({ key: classifyChannel(r.dimensionValues[0].value, r.dimensionValues[1].value), sessions: Number(r.metricValues[0].value) }))
    )
  );
  assert.ok(ch.facebook && ch.instagram && ch.direct && ch.google_organic);
  const eps = buildEpisodes(sessionsRep, eventsRep);
  // 另有一筆寫成 birddrama 的活動、沒有集數 → 歸入「未辨識集數」
  assert.deepEqual(eps, [
    { episode: "EP05", fbSessions: 4, igSessions: 3, calcSessions: 2, lineSessions: 2, inquirySessions: 1 },
    { episode: UNKNOWN_EPISODE, fbSessions: 0, igSessions: 1, calcSessions: 0, lineSessions: 0, inquirySessions: 0 },
  ]);
});
t("UTM 品質：未標記、寫法不一致、非慣用 medium", () => {
  const q = buildUtmQuality(sessionsRep);
  assert.equal(q.socialSessions, 14);
  assert.equal(q.noCampaign, 6);
  assert.equal(q.noContent, 7);
  assert.deepEqual(q.inconsistent, [["bird_drama", "Bird_Drama", "birddrama"]]);
  assert.equal(q.oddMedium[0].label, "ig / story");
});

t("UTM 品質：實際站台情境（舊 bio 連結、未標記的 FB referral）", () => {
  const q = buildUtmQuality({
    rows: [
      row(["instagram", "organic_social", "bio", "(not set)"], [6]),
      row(["instagram", "social", "profile", "bio"], [2]),
      row(["l.facebook.com", "referral", "(referral)", "(not set)"], [1]),
      row(["facebook", "social", "bird_drama", "(not set)"], [1]),
    ],
  });
  assert.equal(q.socialSessions, 10);
  assert.equal(q.noCampaign, 1); // (referral) 是 GA4 預設值，不是活動名稱
  assert.equal(q.noContent, 2); // referral 1 + 短劇未填 1；bio／profile 不計
  assert.deepEqual(q.campaigns.map((c) => c.name), ["bio", "profile", "bird_drama"]);
  assert.deepEqual(q.oddMedium, []); // 未標記的 referral 不再被當成「非慣用 medium」
});
// ---------- 健康檢查 ----------
const baseA = () => ({
  period: resolvePeriod("7d", undefined, new Date("2026-12-16T08:00:00Z")),
  timeZone: "Asia/Taipei",
  todayUsers: 1,
  totals: { users: 16, pageViews: 126, sessions: 30, calc: { events: 40, users: 9, sessions: 11 }, line: { events: 2, users: 2, sessions: 2 }, inquiry: { events: 0, users: 0, sessions: 0 } },
  prev: { users: 10, pageViews: 90, sessions: 20, calc: { events: 10, users: 5, sessions: 5 }, line: { events: 1, users: 1, sessions: 1 }, inquiry: { events: 0, users: 0, sessions: 0 } },
  funnel: { sessions: 30, productSessions: 12, calcPageSessions: 14, calcSessions: 11, ctaSessions: 2, lineSessions: 2, inquirySessions: 0 },
  channels: [],
  topPages: [],
  sources: [],
  topEvents: [],
  trend: [],
  trendGaDays: 7,
  facebook: buildSocial({ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, [], isFacebookSource),
  instagram: buildSocial({ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, [], isInstagramSource),
  episodes: [],
  utmQuality: { socialSessions: 0, noCampaign: 0, noContent: 0, campaigns: [], inconsistent: [], oddMedium: [] },
  hosts: [{ host: "cutepoint.vercel.app", sessions: 30 }],
  backendInquiries: 0,
  fetchedAt: "2026-12-16T08:00:00Z",
});
t("健康檢查：正常資料不產生提醒（真實零值不是異常）", () => {
  const issues = buildHealth(baseA(), { apiStatus: "ok", csvLastImport: "2026-12-14", today: "2026-12-16" });
  assert.deepEqual(issues, []);
});
t("健康檢查：平均每人試算 10 次屬正常（每換一組規格記一次），不提醒", () => {
  const a = baseA();
  a.totals.calc = { events: 40, users: 4, sessions: 5 };
  assert.deepEqual(buildHealth(a, { apiStatus: "ok", csvLastImport: "2026-12-14", today: "2026-12-16" }), []);
});
t("健康檢查：各類異常", () => {
  const a = baseA();
  a.timeZone = "America/Los_Angeles";
  a.trendGaDays = 8;
  a.hosts.push({ host: "cutepoint-git-x.vercel.app", sessions: 3 });
  a.utmQuality = { socialSessions: 10, noCampaign: 8, noContent: 8, campaigns: [], inconsistent: [["a", "A"]], oddMedium: [] };
  a.totals.calc = { events: 150, users: 6, sessions: 6 }; // 平均 25 次／人 → 超過門檻 20
  a.backendInquiries = 2;
  const ids = buildHealth(a, { apiStatus: "stale", lastSuccessAt: "2026-12-16T06:00:00Z", csvLastImport: "2026-11-01", today: "2026-12-16" }).map((x) => x.id);
  for (const id of ["ga_stale", "tz", "range", "preview_host", "utm_missing", "utm_inconsistent", "calc_dup", "inquiry_mismatch", "csv_old"]) assert.ok(ids.includes(id), id);
  assert.ok(buildHealth(null, { apiStatus: "error", csvLastImport: null }).some((x) => x.id === "ga_failed"));
});

// ---------- 洞察與週報 ----------
t("洞察：永遠三項行動；無流量不產生假建議", () => {
  assert.equal(buildInsights({ a: baseA() }).actions.length, 3);
  const empty = baseA();
  empty.totals.sessions = 0;
  const e = buildInsights({ a: empty });
  assert.equal(e.actions.length, 3);
  assert.equal(e.good.length, 0);
});
t("週報包含七個段落", () => {
  const md = buildWeeklyReport({ a: baseA(), health: [] });
  for (let i = 1; i <= 7; i++) assert.ok(md.includes(`## ${i}.`), `缺少第 ${i} 段`);
});


// ---------- 發文助手 ----------
const NOW = "2026-12-16";
t("發文助手：EP05 短劇 → FB 文案附追蹤網址（與規格範例一致）", () => {
  const p = composePost({ text: "《鳥事四起》EP05 小鳥又闖禍了！\n#鳥事四起", today: NOW });
  assert.equal(p.episode, "EP05");
  assert.equal(p.activity, "bird_drama");
  assert.equal(p.recognized, true);
  assert.equal(p.fbUrl, "https://cutepoint.vercel.app/?utm_source=facebook&utm_medium=social&utm_campaign=bird_drama&utm_content=ep05_reel");
  assert.ok(p.fbText.startsWith("《鳥事四起》EP05 小鳥又闖禍了！"));
  assert.ok(p.fbText.endsWith(p.fbUrl));
  assert.equal(p.storyUrl, "https://cutepoint.vercel.app/?utm_source=instagram&utm_medium=social&utm_campaign=bird_drama&utm_content=ep05_story");
  assert.equal(p.bioUrl, "https://cutepoint.vercel.app/?utm_source=instagram&utm_medium=social&utm_campaign=bio&utm_content=bio");
  assert.ok(!p.igText.includes("http")); // IG 內文不放不可點的網址
  assert.ok(p.igText.includes("連結在個人檔案"));
  assert.deepEqual(p.notes, []);
});
t("發文助手：中文「第5集」、重複貼上不會重複加網址或參數", () => {
  const first = composePost({ text: "鳥事四起 第5集 上線！", today: NOW });
  assert.equal(first.episode, "EP05");
  const again = composePost({ text: first.fbText, today: NOW }); // 把已含網址的文案再貼一次
  assert.equal(again.fbText, first.fbText);
  assert.equal(again.fbText.match(/utm_source/g).length, 1);
  assert.equal(again.fbText.match(/https?:\/\//g).length, 1);
});
t("發文助手：舊 UTM／導語行被清掉，沿用原落地頁與其他參數；他站網址保留", () => {
  const p = composePost({
    text: "EP07 彩蛋公開\n👉 立即試算：https://cutepoint.vercel.app/calculator?type=Q&utm_source=fb&utm_campaign=old\n延伸閱讀 https://example.com/a",
    today: NOW,
  });
  const u = new URL(p.fbUrl);
  assert.equal(u.pathname, "/calculator");
  assert.equal(u.searchParams.get("type"), "Q");
  assert.equal(u.searchParams.get("utm_campaign"), "bird_drama");
  assert.equal(p.fbText.match(/utm_source/g).length, 1);
  assert.ok(p.fbText.includes("https://example.com/a"));
  assert.ok(!p.fbText.includes("立即試算：https://cutepoint.vercel.app/calculator?type=Q&utm_source=fb"));
  assert.ok(p.notes.some((n) => n.includes("落地頁")));
});
t("發文助手：IG 文案已有導引就不重複加；已有 bio 說法", () => {
  const p = composePost({ text: "EP05 上線 連結在 bio", today: NOW });
  assert.equal(p.igText, "EP05 上線 連結在 bio");
});
t("發文助手：認不出集數／活動 → 標示未辨識，不報錯、不阻擋", () => {
  const a = composePost({ text: "鳥事四起 新片上線", today: NOW });
  assert.equal(a.activity, "bird_drama");
  assert.equal(a.episode, null);
  assert.ok(a.notes.some((n) => n.includes("未辨識集數")));
  assert.ok(a.fbUrl.includes("utm_content=20261216_post") || a.fbUrl.includes("utm_content=20261216_reel"));
  const b = composePost({ text: "今天天氣真好", today: NOW });
  assert.equal(b.activity, "general");
  assert.equal(b.recognized, false);
  assert.ok(b.notes.length > 0 && b.fbUrl.includes("utm_campaign=general"));
  assert.equal(detectActivity("客製寵物公仔開放預約").activity, "pet_figure");
  assert.equal(detectActivity("聖誕限時優惠").activity, "promo");
});
t("發文助手：手動修正集數／活動；空白與只有網址會報錯", () => {
  const p = composePost({ text: "新片上線", episode: "5", activity: "bird_drama", today: NOW });
  assert.equal(p.episode, "EP05");
  assert.ok(p.fbUrl.includes("ep05_"));
  assert.ok(composePost({ text: "   " }).error);
  assert.ok(composePost({ text: "https://cutepoint.vercel.app/?utm_source=x" }).error);
  assert.equal(stripOwnLinks("a https://cutepoint.vercel.app/x?utm_a=1 b").landing, "https://cutepoint.vercel.app/x");
});
t("集數統計：有短劇活動但認不出集數 → 「未辨識集數」列，排最後", () => {
  const ses = { rows: [row(["facebook", "social", "bird_drama", "ep05_reel"], [4]), row(["instagram", "social", "bird_drama", "20261216_reel"], [2])] };
  const ev = { rows: [row(["instagram", "bird_drama", "20261216_reel", "calculate_price"], [3, 1])] };
  const eps = buildEpisodes(ses, ev);
  assert.equal(eps.at(-1).episode, UNKNOWN_EPISODE);
  assert.equal(eps.at(-1).igSessions, 2);
  assert.equal(eps.at(-1).calcSessions, 1);
  assert.equal(eps[0].episode, "EP05");
});

// ---------- 貼文 CSV ----------
const CSV_POSTS =
  "﻿發文時間(台北),平台,格式,瀏覽次數,觸及人數,瀏覽者,互動\r\n" +
  "12/14 11:55,IG,Reel,137,111,108,3\r\n12/14 11:55,FB,Reel,224,,174,9\r\n11/9 11:13,IG,輪播,134,44,44,7\r\n11/9 11:08,FB,多媒體,202,,67,13\r\n" +
  "12/2 17:36,IG,Reel,133,112,112,3\r\n12/2 17:34,IG,Reel,124,109,109,1\r\n";
const CSV_REACH =
  "﻿發文時間(台北),平台,格式,觸及人數(IG)/瀏覽者(FB),追蹤者,觸及率%,互動\r\n" +
  "12/14 11:55,IG,Reel,111,83,134,3\r\n12/14 11:55,FB,Reel,174,144,121,9\r\n11/9 11:13,IG,輪播,44,83,53,7\r\n";

t("CSV：自動辨識欄位、未提供欄位保持 undefined、年份由資料日期推算", () => {
  const r = parseSocialCsv(CSV_POSTS, { fileName: "FB_IG_貼文_20260922-20261214.csv", today: "2026-12-16" });
  assert.equal(r.fatal, undefined);
  assert.equal(r.dataDate, "2026-12-14");
  assert.equal(r.rows.length, 6);
  const fb = r.rows.find((x) => x.post.platform === "FB" && x.post.at.startsWith("2026-12-14"));
  assert.equal(fb.snap.reach, undefined);
  assert.equal(fb.snap.viewers, 174);
  assert.equal(fb.snap.views, 224);
  assert.equal(r.rows.find((x) => x.post.format === "多圖" && x.post.platform === "IG").post.at, "2026-11-09 11:13");
});
t("CSV：觸及率格式 IG→觸及、FB→瀏覽者；兩份合併不重複計算", () => {
  let s = emptyStore();
  const a = parseSocialCsv(CSV_POSTS, { fileName: "貼文_20261214.csv", today: "2026-12-16" });
  const b = parseSocialCsv(CSV_REACH, { fileName: "觸及率_20261214.csv", today: "2026-12-16" });
  assert.equal(b.rows[0].snap.reach, 111);
  assert.equal(b.rows[1].snap.viewers, 174);
  s = mergeImport(s, a, "a.csv", "2026-12-16T00:00:00Z").store;
  const m = mergeImport(s, b, "b.csv", "2026-12-16T00:00:00Z");
  assert.equal(m.added, 0); // 同貼文同日 → 合併，不新增快照
  assert.equal(m.merged, 3);
  assert.equal(Object.keys(m.store.snapshots).length, 6);
  const lp = latestPosts(m.store);
  assert.equal(lp.length, 6);
  assert.equal(lp.find((p) => p.platform === "IG" && p.at.startsWith("2026-12-14")).followers, 83);
  // 再匯入同一份 → 全部視為重複
  const again = mergeImport(m.store, a, "a.csv", "2026-12-16T01:00:00Z");
  assert.equal(again.added, 0);
  assert.equal(Object.keys(again.store.snapshots).length, 6);
});
t("CSV：不同日期保留新快照，統計只用最新一份；淨增粉數需兩個日期", () => {
  let s = emptyStore();
  s = mergeImport(s, parseSocialCsv(CSV_REACH, { fileName: "IG_20261214.csv", today: "2026-12-16" }), "w1", "x").store;
  assert.equal(followersByPlatform(s).IG.net, null);
  const later = CSV_REACH.replace(/,83,/g, ",90,");
  const r = mergeImport(s, parseSocialCsv(later, { fileName: "IG_20261221.csv", today: "2026-12-22" }), "w2", "y");
  assert.equal(r.added, 3); // 三則貼文（含 FB 一則）× 新日期 → 新增三份快照
  assert.equal(latestPosts(r.store).filter((p) => p.platform === "IG").length, 2);
  assert.equal(followersByPlatform(r.store).IG.net, 7);
  assert.equal(followersByPlatform(r.store).IG.latest, 90);
});
t("CSV：錯誤處理（缺平台、壞日期、缺數字、檔內重複、引號與逗號）", () => {
  const noPlatform = parseSocialCsv("發文時間,格式,互動\r\n12/1 10:00,Reel,3\r\n", { fileName: "a.csv", today: "2026-12-16" });
  assert.ok(noPlatform.fatal.includes("平台"));
  const noTime = parseSocialCsv("平台,互動\r\nFB,3\r\n", { today: "2026-12-16" });
  assert.ok(noTime.fatal.includes("發文時間"));
  const mixed = parseSocialCsv(
    "發文時間,平台,格式,標題,互動\r\n12/1 10:00,FB,Reel,\"EP03, 鳥事四起\",3\r\n13/45 99:99,FB,Reel,x,1\r\n12/1 10:00,FB,Reel,dup,2\r\n12/2 10:00,XX,Reel,y,1\r\n12/3 10:00,IG,相片,z,abc\r\n12/4 10:00,IG,相片,,\r\n",
    { today: "2026-12-16" }
  );
  assert.equal(mixed.rows.length, 1);
  assert.equal(mixed.rows[0].post.title, "EP03, 鳥事四起");
  assert.equal(mixed.errors.length, 5);
  assert.equal(parseCsvText("a;b\n1;2").length, 2);
  assert.equal(parsePostTime("2026-12-14 09:05", "2026-12-16").hour, 9);
  assert.equal(parsePostTime("12/31 10:00", "2026-01-05").at, "2025-12-31 10:00"); // 跨年
  assert.equal(parsePostTime("25:00", "2026-01-05"), null);
});
t("貼文統計：中位數、樣本不足、發布未滿 7 天不納入時段比較", () => {
  const r = parseSocialCsv(CSV_REACH + "12/10 09:00,IG,Reel,60,83,72,1\r\n", { fileName: "IG_20261214.csv", today: "2026-12-16" });
  const s = mergeImport(emptyStore(), r, "f", "x").store;
  const posts = latestPosts(s);
  assert.equal(isMature(posts.find((p) => p.at.startsWith("2026-12-14"))), false);
  assert.equal(isMature(posts.find((p) => p.at.startsWith("2026-11-09"))), true);
  const ig = posts.filter((p) => p.platform === "IG");
  const g = groupStat(ig.filter((p) => p.format === "Reel"));
  assert.equal(g.n, 2);
  assert.equal(g.enough, false);
  assert.equal(g.median, (111 / 83 * 100 + 60 / 83 * 100) / 2);
});

{
  const day = (d, users) => ({ date: `202612${d}`, users, views: users });
  const mk = (trend) => ({ timeZone: "Asia/Taipei", period: { days: 7 }, trend, trendGaDays: trend.filter((x) => x.users !== null).length, totals: { calc: { events: 1, users: 1 }, inquiry: { events: 0 } }, funnel: { calcPageSessions: 0 }, hosts: [], utmQuality: { socialSessions: 0, noCampaign: 0, inconsistent: [] }, backendInquiries: 0 });
  const ids = (t) => buildHealth(mk(t), { apiStatus: "ok", today: "2026-12-29", csvLastImport: "2026-12-27" }).map((x) => `${x.id}:${x.level}`);
  const w = (n) => [22, 23, 24, 25, 26, 27, 28].map((d) => day(d, n.includes(d) ? null : 2));
  assert.deepEqual(ids(w([26])), ["ga_days_quiet:info"]); // 之後有資料 → 不是故障
  assert.deepEqual(ids(w([28])), ["ga_days_missing:warn"]);
  assert.deepEqual(ids(w([26, 27, 28])), ["ga_days_missing:warn"]);
}
{
  const { isTestInquiry } = await import("../src/lib/analytics.ts");
  for (const n of ["測試員", "手機測試", "test", " Test 2", "TESTER"]) assert.equal(isTestInquiry(n), true, n);
  for (const n of ["王小明", "Testa", "Contest", "", undefined]) assert.equal(isTestInquiry(n), false, String(n));
}
console.log(process.exitCode ? `\n有檢查失敗（通過 ${passed}）` : `✓ ${passed} 項檢查全部通過`);
