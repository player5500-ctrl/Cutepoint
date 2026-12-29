import assert from "node:assert/strict";
import * as Y from "../src/lib/youtube.ts";
import * as W from "../src/lib/works.ts";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { process.exitCode = 1; console.log("✗", name, e.message); } };
const pub = "2026-12-20T04:00:00.000Z"; // 太平洋 12/19 20:00
const at = (h) => new Date(Date.parse(pub) + h * 3600_000);
const info = (extra = {}) => ({ id: "v1", title: "《鳥事四起》EP12 運動幣", publishedAt: pub, thumb: "", lengthSec: 20, privacy: "public", live: "none", stats: { views: 100, likes: 5, comments: 0 }, ...extra });
const store = (...infos) => { const s = Y.emptyYtStore(); s.channel = { id: "c", title: "c", thumb: "" }; s.connectedAt = s.verifiedAt = pub; Y.applyVideos(s, [], infos, at(1)); return s; };

t("解析影片：缺少的統計是 null 不是 0；直播片長未知", () => {
  const v = Y.parseVideo({ id: "a", snippet: { title: "x", publishedAt: pub }, statistics: { viewCount: "0" }, contentDetails: { duration: "PT1M5S" }, status: { privacyStatus: "public" } });
  assert.deepEqual(v.stats, { views: 0, likes: null, comments: null }); assert.equal(v.lengthSec, 65);
  assert.equal(Y.durationSec("P0D"), null); assert.equal(Y.durationSec(undefined), null); assert.equal(Y.durationSec("PT1H2S"), 3602);
});
t("同一影片只有一筆；未公開、直播中、未到公開時間不建立", () => {
  const s = store(info(), info({ title: "改名" }), info({ id: "p", privacy: "private" }), info({ id: "u", privacy: "unlisted" }), info({ id: "l", live: "live" }), info({ id: "f", publishedAt: at(5).toISOString() }));
  assert.deepEqual(Object.keys(s.videos), ["v1"]); assert.equal(s.videos.v1.title, "改名");
});
t("快照：滿時點才抓、只抓一次、記錄時間差、逾期不回填", () => {
  const s = store(info());
  assert.equal(Y.applyVideos(s, ["v1"], [info()], at(23.9)), 0);
  assert.equal(Y.applyVideos(s, ["v1"], [info()], at(26)), 1);
  const x = s.videos.v1.snapshots.h24; assert.equal(x.offsetMin, 120); assert.equal(x.capturedAt, at(26).toISOString());
  assert.equal(Y.applyVideos(s, ["v1"], [info({ stats: { views: 999, likes: 9, comments: 9 } })], at(30)), 0);
  assert.equal(s.videos.v1.snapshots.h24.stats.views, 100); assert.equal(s.videos.v1.latest.stats.views, 999);
  const old = store(info()); assert.equal(Y.applyVideos(old, ["v1"], [info()], at(61)), 0);
  assert.equal(Y.ytState(old.videos.v1, "h24", at(61)), "missing"); assert.equal(Y.ytState(old.videos.v1, "h72", at(61)), "pending");
});
t("沒有觀看數 → 不建立快照", () => {
  const s = store(info()); assert.equal(Y.applyVideos(s, ["v1"], [info({ stats: { views: null, likes: null, comments: null } })], at(25)), 0);
});
t("已刪除影片：隔次確認才移除；恢復就取消", () => {
  const s = store(info()); Y.applyVideos(s, ["v1"], [], at(10)); assert.ok(s.videos.v1.missingAt);
  Y.applyVideos(s, ["v1"], [], at(11)); assert.ok(s.videos.v1);
  Y.applyVideos(s, ["v1"], [], at(31)); assert.equal(s.videos.v1, undefined);
  const b = store(info()); Y.applyVideos(b, ["v1"], [], at(10)); Y.applyVideos(b, ["v1"], [info()], at(12)); assert.equal(b.videos.v1.missingAt, undefined);
});
t("日報：太平洋日期、資料未更新就等待、更新後補查", () => {
  const s = store(info()); const v = s.videos.v1;
  assert.deepEqual(Y.reportRange(v, "h24"), { from: "2026-12-19", to: "2026-12-20" });
  s.dataThrough = "2026-12-19"; assert.equal(Y.reportsDue(s, at(30)).length, 0);
  s.dataThrough = "2026-12-20"; assert.deepEqual(Y.reportsDue(s, at(80)).map((x) => x.w), ["h24"]);
  assert.equal(Y.reportsDue(s, at(5)).length, 0);
  v.daily.h24 = { from: "", to: "", at: "", metrics: Y.emptyYtMetrics(), final: true }; assert.equal(Y.reportsDue(s, at(80)).length, 0);
});
t("分析指標：缺欄位是 null；沒有 rows 就是沒有資料；真的 0 保留", () => {
  const rows = Y.reportRows({ columnHeaders: [{ name: "views" }, { name: "shares" }], rows: [[10, 0]] });
  const m = Y.toMetrics(rows[0]); assert.equal(m.views, 10); assert.equal(m.shares, 0); assert.equal(m.engagedViews, null);
  assert.deepEqual(Y.reportRows({ columnHeaders: [{ name: "views" }] }), []); assert.equal(Y.toMetrics(undefined).views, null);
});
t("Shorts 只依官方類型；UNSPECIFIED 或沒回傳 → 未知", () => {
  const k = Y.kindsOf([{ video: "a", creatorContentType: "SHORTS", views: 5 }, { video: "b", creatorContentType: "UNSPECIFIED", views: 9 }, { video: "c", creatorContentType: "videoOnDemand", views: 1 }]);
  assert.equal(k.get("a"), "SHORTS"); assert.equal(k.get("b"), undefined); assert.equal(k.get("c"), "VIDEO_ON_DEMAND");
  assert.equal(store(info({ lengthSec: 15 })).videos.v1.kind, "UNKNOWN");
});
t("錯誤分類", () => {
  assert.equal(Y.classifyYt(400, "invalid_grant", ""), "auth"); assert.equal(Y.classifyYt(401, "authError", ""), "auth");
  assert.equal(Y.classifyYt(403, "quotaExceeded", ""), "quota"); assert.equal(Y.classifyYt(429, "", ""), "quota");
  assert.equal(Y.classifyYt(403, "accessNotConfigured", ""), "disabled"); assert.equal(Y.classifyYt(403, "insufficientPermissions", ""), "scope");
  assert.equal(Y.classifyYt(401, "invalid_client", ""), "config"); assert.equal(Y.classifyYt(500, "backendError", ""), "other");
});
t("排程：沒到期就略過；配額用完等到太平洋午夜；暫時錯誤會重試", () => {
  const s = store(info()); const sync = (h, x = {}) => { s.lastSync = { at: at(h).toISOString(), ok: !x.kind, message: "", ...x }; };
  sync(1); assert.equal(Y.ytSkip(s, at(2)), true); assert.equal(Y.ytSkip(s, at(22)), false); assert.equal(Y.ytSkip(s, at(24.5)), false);
  const reset = Y.nextPacificMidnight(at(1)); assert.equal(reset, "2026-12-20T08:00:00.000Z");
  sync(1, { kind: "quota", retryAfter: reset }); assert.equal(Y.ytSkip(s, at(3)), true); assert.equal(Y.ytSkip(s, at(4.1)), false);
  sync(1, { kind: "network" }); assert.equal(Y.ytSkip(s, at(2)), false);
  sync(1, { kind: "auth" }); assert.equal(Y.ytSkip(s, at(2)), true);
});
t("保存期限：30 天沒確認授權就刪除", () => {
  const s = store(info()); assert.equal(Y.mustPurge(s, at(24 * 29)), false); assert.equal(Y.mustPurge(s, at(24 * 30)), true); assert.equal(Y.mustPurge(Y.emptyYtStore(), at(9999)), false);
});

const item = (key, title, extra = {}) => ({ key, platform: key.split(":")[0], title, category: "鳥事四起", episode: null, at: "2026-12-20 12:00", url: "", metric: "", ...extra });
t("作品配對：集數優先、名稱其次、不同系列同集數不混", () => {
  const { works, loose } = W.matchWorks([
    item("FB:1", "《鳥事四起》EP12 爽中運動幣", { episode: "EP12" }), item("YT:1", "EP12 運動幣", { episode: "EP12" }),
    item("IG:1", "《鳥事四起》爽中運動幣！Q醬破產"), item("YT:2", "鳥有歪理 EP12 累", { category: "鳥有歪理", episode: "EP12" }), item("IG:9", "完全不同的一支"),
  ], W.emptyWorkStore());
  const by = Object.fromEntries(works.map((w) => [w.id, w.items.map((i) => i.key).sort()]));
  assert.deepEqual(by["bird_drama-EP12"], ["FB:1", "IG:1", "YT:1"]); assert.equal(works.find((w) => w.id === "bird_drama-EP12").name, "鳥事四起 EP12｜運動幣"); assert.deepEqual(by["bird_logic-EP12"], ["YT:2"]);
  assert.deepEqual(loose.map((x) => x.key), ["IG:9"]); assert.ok(works.every((w) => w.items.every((i) => !i.confirmed)));
});
t("人工修正優先，可不歸入、可恢復建議；格式錯誤拒絕", () => {
  const items = [item("FB:1", "a", { episode: "EP12" }), item("YT:1", "b", { episode: "EP12" })];
  let s = W.setLinks(W.emptyWorkStore(), { "YT:1": "work-1" }, { id: "work-1", text: "特別篇" });
  const w = W.matchWorks(items, s).works.find((x) => x.id === "work-1"); assert.equal(w.name, "特別篇"); assert.equal(w.items[0].confirmed, true);
  s = W.setLinks(s, { "YT:1": "" }); assert.equal(s.names["work-1"], undefined); assert.equal(W.matchWorks(items, s).works[0].items.length, 1);
  s = W.setLinks(s, { "YT:1": null }); assert.equal(W.matchWorks(items, s).works[0].items.length, 2);
  assert.throws(() => W.setLinks(s, { a: "x y<>" })); assert.throws(() => W.setLinks(s, { a: 1 }));
});
console.log(process.exitCode ? `有檢查失敗（通過 ${n}）` : `check-youtube ${n} 項 PASS`);
