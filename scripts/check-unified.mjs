import assert from "node:assert/strict";
import * as R from "../src/lib/reels.ts";
import * as S from "../src/lib/socialAnalytics.ts";
import * as U from "../src/lib/unified.ts";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { process.exitCode = 1; console.log("✗", name, e.message); } };
const pub = "2026-12-01T00:00:00.000Z";
const at = (h) => new Date(Date.parse(pub) + h * 3600_000);
const m = (views, extra = {}) => ({ ...R.emptyMetrics(), views, ...extra });
const make = (id = "111", platform = "FB", title = "鳥生涼言 B01 退一步", url = `https://www.facebook.com/reel/${id}/`) =>
  R.upsertVideo(R.emptyReelStore(), { platform, videoId: id, publishedAt: pub, url, title, lengthSec: 10 });
const csv = (key, extra = {}) => ({ key, platform: "FB", at: "2026-12-01 08:00", format: "Reel", title: "", date: "2026-12-02", episode: null, variant: null, snapshotCount: 1, snaps: [], ...extra });

t("舊名相容：文案與人工分類都顯示鳥有歪理", () => {
  assert.equal(S.categoryOf("鳥生涼言｜累"), "鳥有歪理");
  assert.equal(S.categoryOf("隨手拍", null, "鳥生涼言"), "鳥有歪理");
  assert.equal(S.categoryOf("鳥有歪理 EP02"), "鳥有歪理");
  assert.equal(S.categoryOf("鳥事四起 EP13"), "鳥事四起");
  assert.ok(!S.CATEGORIES.includes("鳥生涼言"));
});
t("UTM：bird_logic／bio，舊 profile 不算未標記", () => {
  const p = S.composePost({ text: "《鳥有歪理》B01 reel", today: "2026-12-28" });
  assert.equal(p.activity, "bird_logic"); assert.ok(p.fbUrl.includes("utm_campaign=bird_logic&utm_content=b01_reel"), p.fbUrl);
  assert.ok(p.bioUrl.includes("utm_campaign=bio&utm_content=bio"), p.bioUrl);
  assert.equal(S.composePost({ text: "鳥生涼言 新片" }).activity, "bird_logic");
});
t("鳥有歪理 B01 集數", () => assert.equal(U.episodeOf(make()), "B01"));
t("API＋CSV 同一支只算一次（ID 或網址）", () => {
  const r = make();
  for (const p of [csv("FB|id:111"), csv("FB|x", { url: "https://www.facebook.com/reel/111" })]) {
    const u = U.unify([r], [p]);
    assert.equal(u.rows.length, 1); assert.equal(u.rows[0].source, "API＋CSV");
  }
  assert.equal(U.unify([r], [csv("FB|id:111", { platform: "IG" })]).rows.length, 2);
});
t("只有時間相近 → 待確認，不併入", () => {
  const u = U.unify([make()], [csv("FB|time")]);
  assert.equal(u.rows.find((x) => x.source === "CSV").pending, true);
});
t("缺值、待同步、失敗、缺失與真實 0 分開", () => {
  const r = make();
  assert.equal(R.metricText(r, "h24", "views", at(1)), "待同步");
  assert.equal(R.metricText(r, "h24", "views", at(100)), "缺失");
  R.recordError(r, "x", at(25)); assert.equal(R.metricText(r, "h24", "views", at(25)), "同步失敗");
  R.applyCapture(r, m(10, { likes: 0 }), at(26), "meta_api");
  assert.equal(R.metricText(r, "h24", "likes", at(27)), "0");
  assert.equal(R.metricText(r, "h24", "reach", at(27)), "未提供");
});
t("快照品質與預設排行只列標準", () => {
  const q = (h) => { const r = make(); R.applyCapture(r, m(5), at(h), "meta_api"); return r; };
  assert.equal(R.quality(q(26).snapshots.h24), "standard");
  assert.equal(R.quality(q(29).snapshots.h24), "delayed");
  assert.equal(R.quality(q(31).snapshots.h24), "reference");
  assert.equal(R.ranking([q(31)], "FB", "h24", true).length, 0);
  assert.equal(R.ranking([q(31)], "FB", "h24").length, 1);
});
t("播放 0 有觀看時間：列異常、不排行", () => {
  const r = make(); R.applyCapture(r, m(0, { avgWatchSec: 3 }), at(24), "meta_api");
  assert.equal(R.ranking([r], "FB", "h24").length, 0);
  const store = { reels: { [r.id]: r }, lastSync: null };
  const { rows, duplicates } = U.unify([r], []);
  assert.ok(U.qualityIssues(store, rows, duplicates, S.emptyStore(), at(25)).some((i) => i.id === "views0"));
});
t("到期優先、不重查舊影片、剛抓過不重抓", () => {
  const old = make("old"); old.publishedAt = "2026-09-01T00:00:00.000Z"; old.latest = { at: old.publishedAt, metrics: m(1) };
  const fresh = make("fresh"); R.applyCapture(fresh, m(1), at(2), "meta_api");
  const due = make("due");
  const ids = R.planTargets([old, fresh, due], at(24.5), true).map((r) => r.videoId);
  assert.deepEqual([...ids].sort(), ["due", "fresh"]);
  assert.ok(!R.planTargets([fresh], at(2.5), true).length);
  assert.deepEqual([1, 2, 3, 9].map((c) => R.backoffMs(c) / 3600_000), [1, 2, 4, 8]);
});
t("不足 3 支不排名", () => {
  const r = make(); R.applyCapture(r, m(5), at(24), "meta_api");
  assert.equal(U.compare([r], "FB", "category", []).ranked, false);
  const w = U.smartWeekly({ reels: [r], issues: [], site: null, now: at(30) });
  assert.equal(w.sections.length, 7); assert.equal(w.actions.length, 3);
  assert.ok(w.sections[1].lines.join().includes("不排名"));
});
t("舊片不算缺失；清單顯示日期與文案而非內部代號", () => {
  const old = make("old"); const r = make("222", "FB", "", "");
  const store = { reels: { [old.id]: old, [r.id]: r }, lastSync: null };
  const at30d = at(24 * 30);
  const u = U.unify([old, r], []);
  assert.ok(!U.qualityIssues(store, u.rows, u.duplicates, S.emptyStore(), at30d).some((i) => i.id === "snapshots"));
  const fix = U.qualityIssues(store, u.rows, u.duplicates, S.emptyStore(), at30d).find((i) => i.id === "series").fix;
  assert.ok(fix.includes("12/1 08:00") && fix.includes("（無文案）") && !fix.includes("FB:222"), fix);
});
t("公開時間配對：IG 與已確認公開時間的 FB 自動配對；不唯一或時間未確認就維持待確認", () => {
  const ig = { ...make("i1", "IG", "《鳥事四起》AI也想離職 本來想靠 AI 提高工作效率"), exactTime: true };
  const p = csv("IG|t", { platform: "IG", at: "2026-12-01 08:01", reach: 24 });
  const u = U.unify([ig], [p]);
  assert.equal(u.rows.length, 1); assert.equal(u.rows[0].byTime, true); assert.equal(u.rows[0].source, "API＋CSV");
  assert.equal(U.enrich([p], u.rows)[0].category, "鳥事四起");
  assert.equal(U.unify([ig], [p, { ...p, key: "IG|t2" }]).rows.filter((x) => x.pending).length, 2);
  assert.equal(U.unify([ig], [{ ...p, format: "其他" }]).rows.length, 2);
  assert.equal(U.unify([{ ...ig, exactTime: undefined }], [p]).rows.length, 2);
});
t("同文案的 FB／IG 互相帶入集數", () => {
  const cap = "《鳥事四起》AI也想離職 本來想靠 AI 提高工作效率 結果";
  const u = U.unify([make("f", "FB", `🐱 ${cap} https://x.tw/?utm_content=ep10_reel`), make("g", "IG", cap)], []);
  assert.deepEqual(u.rows.map((x) => x.episode), ["EP10", "EP10"]);
});
t("追蹤啟用前就過期的時點不算缺失", () => {
  const old = make("a"); const b = make("b"); R.applyCapture(b, m(5), at(73), "meta_api");
  const c = make("c"); c.publishedAt = at(48).toISOString(); // 24H 目標 72h，期限 108h
  const iss = (now) => U.qualityIssues({ reels: { a: old, b, c }, lastSync: null }, [], [], S.emptyStore(), now).find((i) => i.id === "snapshots")?.title ?? "";
  assert.ok(iss(at(80)).length === 0, iss(at(80)));
  assert.ok(iss(at(110)).includes("缺失 2 個"), iss(at(110))); // a 的 72H、c 的 24H
});
console.log(process.exitCode ? `有檢查失敗（通過 ${n}）` : `check-unified ${n} 項 PASS`);
