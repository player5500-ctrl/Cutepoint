import assert from "node:assert/strict";
import * as R from "../src/lib/reels.ts";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { process.exitCode = 1; console.log("✗", name, e.message); } };
const pub = "2026-12-01T00:00:00.000Z";
const at = (h) => new Date(Date.parse(pub) + h * 3600_000);
const m = (views, extra = {}) => ({ ...R.emptyMetrics(), views, ...extra });
const make = (store = R.emptyReelStore(), platform = "IG", videoId = "1") =>
  R.upsertVideo(store, { platform, videoId, publishedAt: pub, url: "", title: "t", lengthSec: null });

t("24H、72H 分開儲存且不被覆蓋", () => {
  const r = make();
  R.applyCapture(r, m(100), at(24.5), "meta_api");
  R.applyCapture(r, m(150), at(30), "meta_api");
  R.applyCapture(r, m(300), at(72.2), "meta_api");
  R.applyCapture(r, m(999), at(200), "meta_api");
  assert.equal(r.snapshots.h24.metrics.views, 100);
  assert.equal(r.snapshots.h72.metrics.views, 300);
  assert.equal(r.latest.metrics.views, 999);
  assert.deepEqual(R.growth(r), { inc: 200, rate: 200 });
});
t("重複同步不重複", () => {
  const s = R.emptyReelStore();
  const r = make(s);
  assert.equal(R.applyCapture(r, m(100), at(24), "meta_api").length, 1);
  assert.equal(R.applyCapture(r, m(100), at(24.1), "meta_api").length, 0);
  make(s);
  assert.equal(Object.keys(s.reels).length, 1);
  assert.equal(s.reels["IG:1"].snapshots.h24.metrics.views, 100);
});
t("每天抓一次：滿時點後 36 小時內第一次抓到的算數，記下實際時數；超過不補", () => {
  const a = make(); R.applyCapture(a, m(5), at(47), "meta_api");
  assert.equal(a.snapshots.h24.qualified, true); assert.equal(R.actualHours(a, "h24"), 47);
  assert.equal(a.snapshots.h24.capturedAt, at(47).toISOString());
  assert.equal(R.ranking([a], "IG", "h24").length, 1);
  R.applyCapture(a, m(9), at(59), "meta_api"); assert.equal(a.snapshots.h24.metrics.views, 5); // 不覆蓋
  const b = make(); R.applyCapture(b, m(1), at(60.1), "meta_api");
  assert.equal(b.snapshots.h24, undefined); assert.equal(R.statusOf(b, "h24", at(60.1)), "missing");
  const c = make(); R.applyCapture(c, m(1), at(23.9), "meta_api"); assert.equal(c.snapshots.h24, undefined); // 未滿不抓
  // 舊資料中標為逾時的快照仍不列入排行
  const d = make(); R.applyCapture(d, m(1), at(25), "meta_api"); d.snapshots.h24.qualified = false;
  assert.equal(R.statusOf(d, "h24", at(26)), "reference"); assert.equal(R.ranking([d], "IG", "h24").length, 0);
});
t("舊影片不回填", () => {
  const r = make();
  R.applyCapture(r, m(500), at(500), "meta_api");
  assert.deepEqual(r.snapshots, {});
  assert.equal(R.statusOf(r, "h24", at(500)), "missing");
  assert.equal(R.statusOf(r, "h72", at(500)), "missing");
});
t("API 失敗不把資料改成 0", () => {
  const r = make();
  R.applyCapture(r, m(80, { likes: 5 }), at(10), "meta_api");
  R.recordError(r, "boom", at(24.2));
  assert.equal(r.latest.metrics.views, 80);
  assert.equal(r.snapshots.h24, undefined);
  assert.equal(R.statusOf(r, "h24", at(24.3)), "failed");
  R.applyCapture(r, m(null), at(24.4), "meta_api");
  assert.equal(r.latest.metrics.views, 80);
  assert.equal(r.snapshots.h24, undefined);
  R.applyCapture(r, m(90), at(24.6), "meta_api");
  assert.equal(r.snapshots.h24.metrics.likes, null);
  assert.equal(r.latest.metrics.likes, 5);
  assert.equal(r.errors.h24, undefined);
});
t("平台不混淆", () => {
  const s = R.emptyReelStore();
  const f = make(s, "FB", "1"), i = make(s, "IG", "1");
  R.applyCapture(f, m(10), at(24), "meta_api");
  R.applyCapture(i, m(20), at(24), "meta_api");
  assert.equal(Object.keys(s.reels).length, 2);
  assert.deepEqual(R.ranking(Object.values(s.reels), "FB", "h24").map((x) => x.views), [10]);
});
t("人工更正留紀錄", () => {
  const r = make();
  assert.throws(() => R.correct(r, "h24", m(1), "x", at(30)));
  R.applyCapture(r, m(10), at(24), "meta_api");
  assert.throws(() => R.correct(r, "h24", m(1), " ", at(30)));
  R.correct(r, "h24", m(11), "抄錯", at(30));
  assert.equal(r.audit[0].before.views, 10);
  assert.equal(r.snapshots.h24.metrics.views, 11);
  assert.equal(r.snapshots.h24.capturedAt, at(24).toISOString());
});
t("7 天快照獨立儲存", () => {
  const r = make();
  R.applyCapture(r, m(100), at(24), "meta_api");
  R.applyCapture(r, m(700), at(168.5), "meta_api");
  assert.equal(r.snapshots.d7.metrics.views, 700);
  assert.equal(r.snapshots.d7.qualified, true);
  assert.equal(r.snapshots.h24.metrics.views, 100);
  assert.equal(r.snapshots.h72, undefined);
});
t("Meta 回應解析：缺的指標是 null，不是 0", () => {
  const ig = R.parseIg({ views: 90, shares: 0, ig_reels_avg_watch_time: 4321, reels_skip_rate: 40 });
  assert.equal(ig.views, 90); assert.equal(ig.shares, 0); assert.equal(ig.reach, null);
  assert.equal(ig.avgWatchSec, 4.3); assert.equal(ig.retention3s, 60);
  assert.equal(ig.completionRate, null); assert.equal(ig.newFollowers, null); assert.equal(ig.totalWatchSec, null);
  const fb = R.parseFb({ blue_reels_play_count: 200, post_video_view_time: 65000, post_video_social_actions: { COMMENT: 2 }, post_video_followers: 1 });
  assert.equal(fb.views, 200); assert.equal(fb.totalWatchSec, 65); assert.equal(fb.comments, 2); assert.equal(fb.shares, 0); // 欄位有回傳但沒列出 → 0
  assert.equal(fb.reach, null); assert.equal(fb.likes, null); assert.equal(fb.completionRate, null); assert.equal(fb.newFollowers, 1);
  assert.equal(R.parseFb({}).views, null);
  assert.equal(R.parseFb({}).comments, null); assert.equal(R.parseFb({}).shares, null); // 整個欄位沒回傳 → 不填 0
  assert.equal(R.parseFb({ post_video_social_actions: {} }).comments, 0);
  assert.equal(R.parseFb({ post_total_media_view_unique: 77 }).reach, 77);
  assert.equal(R.parseFb({ post_impressions_unique: 5 }).reach, 5);
});
t("FB 完播率只在留存曲線格式正確時才算", () => {
  assert.equal(R.completionFromGraph({ 0: 1, 1: 0.8, 2: 0.5, 3: 0.25 }), 25);
  assert.equal(R.completionFromGraph({ 0: 100, 1: 80, 2: 31.26 }), 31.3);
  for (const bad of [null, "x", [], {}, { 0: 1, 1: 0.5 }, { a: 1, b: 2, c: 3 }, { 0: 500, 1: 300, 2: 120 }, { 0: 0, 1: 0, 2: 0 }]) assert.equal(R.completionFromGraph(bad), null);
});
t("Meta 錯誤分類", () => {
  assert.equal(R.classify(190), "token");
  assert.equal(R.classify(10), "permission"); assert.equal(R.classify(200), "permission");
  assert.equal(R.classify(4), "rate"); assert.equal(R.classify(80001), "rate");
  assert.equal(R.classify(100, 33), "notfound"); assert.equal(R.classify(100), "unsupported");
  assert.equal(R.classify(1), "other");
});
t("不追蹤：不擷取、不算失敗、不進排行，恢復後照常", () => {
  const a = make(); R.applyCapture(a, m(7), at(25), "meta_api");
  const b = make(); b.ignored = true;
  assert.deepEqual(R.dueWindows(b, at(25)), []);
  R.recordError(b, "x", at(25)); assert.deepEqual(b.errors, {});
  assert.deepEqual(R.applyCapture(b, m(3), at(25), "meta_api"), []); assert.equal(b.snapshots.h24, undefined);
  assert.equal(R.statusOf(b, "h24", at(25)), "ignored");
  a.ignored = true; assert.equal(R.ranking([a], "IG", "h24").length, 0); assert.equal(a.snapshots.h24.metrics.views, 7); // 資料保留
  a.ignored = false; assert.equal(R.ranking([a], "IG", "h24").length, 1);
  b.ignored = false; assert.deepEqual(R.dueWindows(b, at(25)), ["h24"]);
});
t("Meta 公開狀態與時間", () => {
  const f = (publish_status, publish_time) => R.publishInfo({ publishing_phase: { status: "complete", publish_status, publish_time } });
  assert.deepEqual(f("published", 1764547200), { publishedAt: "2025-12-01T00:00:00.000Z" });
  assert.deepEqual(f("scheduled", "2026-12-31T04:00:00+0000"), { publishedAt: "2026-12-31T04:00:00.000Z", unpublished: true });
  assert.deepEqual(f("draft"), { unpublished: true }); assert.deepEqual(R.publishInfo(undefined), {}); assert.deepEqual(f("published"), {});
  assert.equal(R.publishInfo({ publishing_phase: { publish_status: "published", publish_time: at(9).toISOString() } }, at(1)).unpublished, true); // 時間還沒到
});
t("未公開不建立紀錄；舊的未公開紀錄移除；公開後才記；有播放的不刪", () => {
  const v = (id, h, x = {}) => ({ platform: "FB", videoId: id, publishedAt: at(h).toISOString(), url: "", title: "t", lengthSec: null, exactTime: true, ...x });
  const s = R.emptyReelStore();
  const stale = make(s, "FB", "new-year"); stale.latest = { at: at(9).toISOString(), metrics: m(0, { totalWatchSec: 19 }) };
  R.applyCapture(make(s, "FB", "gone"), m(50), at(24), "meta_api"); make(s, "IG", "ig");
  assert.equal(R.applyList(s, [v("live", 0), v("draft", 90, { unpublished: true })]), true);
  assert.deepEqual(Object.keys(s.reels).sort(), ["FB:gone", "FB:live", "IG:ig"]);
  assert.equal(R.applyList(s, [v("live", 0)]), false);
  assert.equal(R.applyList(s, []), false); // 清單讀取失敗不刪任何東西
  R.applyList(s, [v("live", 0), v("new-year", 200)]);
  assert.equal(s.reels["FB:new-year"].publishedAt, at(200).toISOString()); assert.equal(s.reels["FB:new-year"].latest, null);
  const full = R.emptyReelStore(); make(full, "FB", "older"); R.applyList(full, [v("x", 5)], 1); assert.ok(full.reels["FB:older"]); // 清單滿額，更舊的不動
});
t("排程影片：公開前不抓、不排行；公開時間更正後快照重新歸位且留紀錄", () => {
  const s = R.emptyReelStore(); const r0 = make(s, "FB", "9");
  R.applyCapture(r0, m(184), at(100), "meta_api"); assert.ok(r0.snapshots.h72);
  const info = { platform: "FB", videoId: "9", url: "", title: "t", lengthSec: null, exactTime: true };
  const a = R.upsertVideo(s, { ...info, publishedAt: at(70).toISOString() }, at(101));
  assert.equal(a.snapshots.h24.metrics.views, 184); assert.equal(a.snapshots.h72, undefined); assert.equal(R.actualHours(a, "h24"), 30);
  assert.equal(a.audit.length, 1); assert.equal(a.audit[0].before.views, 184);
  assert.equal(R.upsertVideo(s, { ...info, publishedAt: at(70).toISOString() }, at(102)).audit.length, 1); // 重複同步不重複記
  const b = R.upsertVideo(s, { ...info, publishedAt: at(300).toISOString() }, at(103));
  assert.deepEqual(b.snapshots, {}); assert.equal(b.latest, null); assert.equal(b.audit.length, 2);
  const c = R.upsertVideo(s, { ...info, publishedAt: at(300).toISOString() }, at(325));
  assert.deepEqual(R.dueWindows(c, at(325)), ["h24"]);
});
t("播放 0 卻有觀看時間：不鎖成快照，下次重試", () => {
  const r = make(); assert.deepEqual(R.applyCapture(r, m(0, { totalWatchSec: 19 }), at(24), "meta_api"), []);
  assert.equal(R.applyCapture(r, m(12), at(25), "meta_api").length, 1);
});
t("每小時排程：沒有到期就跳過；有到期或清單太舊才做", () => {
  const s = R.emptyReelStore(); make(s); assert.equal(R.nothingDue(s, at(1)), false);
  s.lastSync = { at: at(10).toISOString(), ok: true, message: "" };
  assert.equal(R.nothingDue(s, at(20)), true); assert.equal(R.nothingDue(s, at(24)), false); assert.equal(R.nothingDue(s, at(31)), false);
});
console.log(process.exitCode ? `有檢查失敗（通過 ${n}）` : `check-reels ${n} 項 PASS`);
