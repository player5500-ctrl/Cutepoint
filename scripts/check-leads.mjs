import assert from "node:assert/strict";
import * as L from "../src/lib/leads.ts";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { process.exitCode = 1; console.log("✗", name, e.message); } };
const inc = (id, text, extra = {}) => ({ commentId: id, platform: "FB", postId: "p1", postName: "鳥事四起 EP01", url: "", text, at: `2026-12-2${id.length}T00:00:00Z`, author: "a", replied: null, ...extra });

t("分類規則", () => {
  const want = {
    這隻鳥公仔好可愛: "一般互動", 請問公仔多少錢: "價格詢問", "哈哈哈 😂": "一般互動", 笑了好久: "一般互動", 好久沒看到了: "一般互動",
    想買一隻: "購買意願", 哪裡買: "購買意願", "可以做我家狗狗嗎": "客製化需求", "照片可以做嗎": "客製化需求", "有客製寵物公仔嗎": "客製化需求",
    "做一個要多久？": "交期詢問", 請問一下: "待確認", "這個怎麼算": "價格詢問", "LALA 為什麼生氣？": "一般互動",
  };
  for (const [text, k] of Object.entries(want)) assert.equal(L.classifyComment(text), k, text);
});

t("去重、同一人多則只算一個商機、人工設定不被覆蓋", () => {
  const s = L.emptyLeadStore();
  assert.equal(L.mergeComments(s, [inc("1", "多少錢"), inc("22", "可以做嗎")]), 2);
  assert.equal(L.mergeComments(s, [inc("1", "多少錢")]), 0);
  assert.equal(L.mergeComments(s, [inc("9", "多少錢", { at: s.comments["FB:1"].at })]), 0);
  assert.equal(L.cards(s).length, 1);
  assert.equal(L.stats(L.cards(s), "2026-12-01", "2026-12-31").potential, 1);
  assert.equal(L.stats(L.cards(s), "2026-12-01", "2026-12-31").confirmed, 0);
  s.leads["FB:1"] = { status: "洽談中", category: "購買意願", setAt: "2026-12-30T00:00:00Z" };
  L.mergeComments(s, [inc("1", "多少錢", { replied: true })]);
  const [c] = L.cards(s);
  assert.deepEqual([c.status, c.category, c.confirmed], ["洽談中", "購買意願", true]);
});

t("回覆偵測、一般留言不是商機、刪除後不再抓回", () => {
  const s = L.emptyLeadStore();
  L.mergeComments(s, [inc("1", "多少錢", { replied: true }), inc("333", "好可愛", { author: "b" })]);
  const by = Object.fromEntries(L.cards(s).map((c) => [c.id, c]));
  assert.equal(by["FB:1"].status, "已回覆");
  assert.equal(by["FB:333"].status, "非商機");
  assert.equal(by["FB:333"].commercial, false);
  delete s.comments["FB:1"];
  s.removed.push("FB:1");
  assert.equal(L.mergeComments(s, [inc("1", "多少錢")]), 0);
});

t("結案後的新詢問另開一筆；手動關聯只算一次", () => {
  const s = L.emptyLeadStore();
  L.mergeComments(s, [inc("1", "多少錢")]);
  s.leads["FB:1"] = { status: "已成交" };
  L.mergeComments(s, [inc("22", "想買第二個")]);
  assert.equal(L.cards(s).length, 2);
  s.leads["FB:22"] = { linkedTo: "FB:1" };
  assert.equal(L.opportunities(L.cards(s)).length, 1);
  s.leads["FB:1"].linkedTo = "FB:22"; // 互相指向也不可卡住
  assert.ok(L.opportunities(L.cards(s)).length >= 1);
});

t("每週段落：未取得的平台不當 0、樣本不足要標示", () => {
  const s = L.emptyLeadStore();
  L.mergeComments(s, [inc("1", "多少錢")]);
  const w = L.leadWeekly(L.cards(s), () => ({ series: "鳥事四起", name: "EP01" }), ["IG"], new Date("2026-12-22T00:00:00Z"));
  assert.match(w.lines.join("\n"), /IG 留言尚未取得/);
  assert.match(w.lines.join("\n"), /樣本不足/);
});

console.log(process.exitCode ? "check-leads 失敗" : `check-leads ${n} 項 PASS`);
