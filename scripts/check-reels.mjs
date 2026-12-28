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
t("60 分內合格，超過標示逾時且不排名", () => {
  const a = make(); R.applyCapture(a, m(1), at(25), "meta_api"); assert.equal(a.snapshots.h24.qualified, true);
  const b = make(); R.applyCapture(b, m(1), new Date(at(25).getTime() + 1000), "meta_api"); assert.equal(b.snapshots.h24.qualified, false);
  assert.equal(R.statusOf(b, "h24", at(26)), "late");
  assert.equal(R.ranking([b], "IG", "h24").length, 0);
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
console.log(process.exitCode ? `有檢查失敗（通過 ${n}）` : `check-reels ${n} 項 PASS`);
