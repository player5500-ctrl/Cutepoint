import assert from "node:assert/strict";
import * as s from "../src/lib/socialAnalytics.ts";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { process.exitCode = 1; console.log("✗", name, e.message); } };
const today = "2026-12-22";
const parse = (csv, extra = {}) => s.parseSocialCsv(csv, { fileName: "x.csv", today, ...extra });
const imp = (store, csv, extra) => s.mergeImport(store, parse(csv, extra), "f", "2026-12-22T00:00:00Z");

const A = "發文時間,平台,格式,瀏覽次數,觸及人數\n12/10 10:00,IG,Reel,100,80";
t("重複匯入不重算", () => {
  const one = imp(s.emptyStore(), A, { dataDate: "2026-12-11" });
  const two = imp(one.store, A, { dataDate: "2026-12-11" });
  assert.equal(two.added, 0); assert.equal(two.merged, 1);
  assert.equal(s.latestPosts(two.store)[0].views, 100);
});
t("不同日期不相加；缺的指標沿用最近一次", () => {
  let st = imp(s.emptyStore(), A, { dataDate: "2026-12-11" }).store;
  st = imp(st, "發文時間,平台,格式,觸及人數,新增追蹤者\n12/10 10:00,IG,Reel,200,3", { dataDate: "2026-12-17" }).store;
  const p = s.latestPosts(st)[0];
  assert.equal(p.views, 100); assert.equal(p.reach, 200); assert.equal(p.snapshotCount, 2);
  assert.equal(s.perThousandReach(p.newFollowers, p.reach), 15);
  assert.equal(s.windowSnapshot(p, "24h").reach, 80);
  assert.equal(s.windowSnapshot(p, "7d").reach, 200);
  assert.equal(s.windowSnapshot(p, "72h"), null);
  assert.equal(p.completionRate, undefined);
});
t("有無貼文編號視為同一則", () => {
  let st = imp(s.emptyStore(), "貼文編號,發文時間,平台,格式,觸及人數\n9,12/10 10:00,IG,Reel,80", { dataDate: "2026-12-11" }).store;
  st = imp(st, A, { dataDate: "2026-12-11" }).store;
  assert.equal(Object.keys(st.posts).length, 1);
});
t("時間差 1 分鐘、無格式欄視為同一則", () => {
  let st = imp(s.emptyStore(), A, { dataDate: "2026-12-11" }).store;
  st = imp(st, "發文時間,平台,觀看次數\n12/10 09:59,IG,120", { dataDate: "2026-12-12" }).store;
  assert.equal(Object.keys(st.posts).length, 1);
  assert.equal(s.latestPosts(st)[0].format, "Reel");
});
t("相隔 1 分鐘的兩支影片不互併", () => {
  const two = "發文時間,平台,格式,觸及人數\n12/2 17:34,IG,Reel,109\n12/2 17:33,IG,Reel,19";
  let st = imp(s.emptyStore(), two, { dataDate: "2026-12-14" }).store;
  assert.equal(Object.keys(st.posts).length, 2);
  st = imp(st, two, { dataDate: "2026-12-20" }).store;
  assert.equal(Object.keys(st.posts).length, 2);
});
t("人工欄位對應", () => {
  const csv = "什麼時候,平台,看了幾次\n12/10 10:00,FB,5";
  const bad = parse(csv);
  assert.ok(bad.fatal); assert.deepEqual(bad.unknown, ["什麼時候", "平台", "看了幾次"].filter((h) => h !== "平台"));
  const ok = parse(csv, { mapping: { 什麼時候: "time", 看了幾次: "views" } });
  assert.equal(ok.rows[0].snap.views, 5);
});
t("秒數與百分比", () => {
  const r = parse("發文時間,平台,平均觀看時間,平均觀看百分比,完播率,影片長度,統計時點\n12/10 10:00,IG,0:12,45%,,0:30,24h");
  assert.equal(r.rows[0].snap.avgWatchSec, 12); assert.equal(r.rows[0].snap.avgWatchPct, 45);
  assert.equal(r.rows[0].snap.completionRate, undefined); assert.equal(r.rows[0].post.lengthSec, 30);
  assert.equal(r.rows[0].snap.window, "24h");
});
t("A/B UTM", () => {
  const p = s.composePost({ text: "鳥事四起 EP11 B版 reel", today });
  assert.ok(p.fbUrl.includes("utm_source=facebook") && p.fbUrl.endsWith("utm_content=ep11_reel_b"), p.fbUrl);
  assert.ok(p.storyUrl.endsWith("utm_content=ep11_story_b"));
  assert.equal(s.extractEpisode("ep11_reel_b"), "EP11"); assert.equal(s.extractVariant("ep11_reel_b"), "B");
  assert.ok(p.bioUrl.endsWith("utm_content=bio"));
  assert.equal(s.extractVariant("版本A"), "A"); assert.equal(s.extractVariant("lab reel"), null);
});
t("多裝置合併不互相覆蓋", () => {
  const a = imp(s.emptyStore(), A, { dataDate: "2026-12-11" }).store;
  const b = imp(s.emptyStore(), A.replace("IG", "FB"), { dataDate: "2026-12-11" }).store;
  const m = s.mergeStores(a, b);
  assert.equal(Object.keys(m.posts).length, 2);
  assert.deepEqual(s.mergeStores(m, b), m);
  assert.deepEqual(s.normalizeStore({ version: 2, posts: {}, snapshots: {} }).episodes, {});
});
t("樣本不足不下判斷", () => {
  const r = s.reviewReels(s.latestPosts(imp(s.emptyStore(), A, { dataDate: "2026-12-11" }).store), [], today);
  assert.ok(r.best.every((x) => x.includes("樣本不足")));
});
console.log(process.exitCode ? `有檢查失敗（通過 ${n}）` : `check-social-v2 ${n} 項 PASS`);
// 分類與完整性（2026-12-28）
{
  const eq = (a, b) => assert.deepEqual(a, b);
  eq(s.categoryOf("鳥生涼言｜今天也很累"), "鳥生涼言");
  eq(s.categoryOf("鳥事四起 EP13 #3D列印"), "鳥事四起");
  eq(s.categoryOf("寵物3D公仔開箱"), "3D商品影片");
  eq(s.categoryOf(undefined), "未分類");
  eq(s.categoryOf("隨手拍", null, "鳥生涼言"), "鳥生涼言");
  eq(s.coverage([{ shares: 0, views: 10 }, { shares: null, views: 10 }]).map((x) => x.have), [0, 0, 1, 0]);
  console.log("check 分類／完整性 PASS");
}
