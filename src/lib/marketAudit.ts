// AI 市調室的審查核心：文字判讀 → 初步檢查 → 八道審查 → 裁決。純函式，規則檢測與 ChatGPT 貼回共用同一套。
// 原則：只有「看得到、指得出來」的證據才能扣分。沒出現某個關鍵字不是證據，最多只能說「待確認」。
// ponytail: 這是可解釋的文字線索判讀，不是語言模型；看不出來的地方一律回報資料不足，要更深的語意判讀請走 ChatGPT 手動流程。

export const RULESET = "審查規則 R1";
export type ContentType = "A" | "B" | "C" | "D" | "E" | "F";
export const TYPE_LABEL: Record<ContentType, string> = { A: "短影音劇本", B: "鳥有歪理短篇獨白", C: "社群發布文案", D: "商品銷售文案", E: "實際影片", F: "圖片及視覺素材" };
/** 評分規則組：E、F 沒有可檢查的文字特徵，沿用所屬面向的規則組，只有附上的文字會被檢查 */
export type RuleKind = "bird" | "video" | "copy" | "product";

export type Verdict = "CONFIRMED" | "REJECTED" | "NOT_APPLICABLE" | "INSUFFICIENT_EVIDENCE" | "RISK_ONLY";
export const VERDICTS: Record<Verdict, { text: string; dot: string; tone: string }> = {
  CONFIRMED: { text: "確認成立", dot: "🔴", tone: "bg-rose-50 border-rose-300 text-rose-800" },
  RISK_ONLY: { text: "待驗證風險", dot: "🟡", tone: "bg-yellow-50 border-yellow-300 text-yellow-800" },
  REJECTED: { text: "撤銷誤判", dot: "🟢", tone: "bg-emerald-50 border-emerald-300 text-emerald-800" },
  NOT_APPLICABLE: { text: "不適用", dot: "⚪", tone: "bg-gray-100 border-gray-300 text-gray-700" },
  INSUFFICIENT_EVIDENCE: { text: "資料不足", dot: "⚪", tone: "bg-gray-100 border-gray-300 text-gray-700" },
};
export const GATES = ["證據", "反向證據", "適用性", "語意理解", "因果關係", "修改必要性", "評分一致性", "自我偏誤"] as const;
export const SOURCES = { rule: "規則檢測", crowd: "虛擬受眾評估", ai: "AI模擬推估" } as const;
/** 沒有成立的問題時，各處統一使用的句子 */
export const NO_ISSUE = "目前未發現有充分依據的問題。";
export const KEEP = "目前無明確必要修改項目，建議保留原版。";
export const NOT_ENOUGH = "暫無法完整評估";

export interface AuditItem {
  key: string; dimKey: string; dim: string; item: string;
  claim: string; // 初步判斷
  evidence: string[]; counter: string[]; // 支持證據、反方證據
  applicable: boolean; reason: string; verdict: Verdict;
  raw: number; final: number; // 原始扣分、最終扣分（換算成總分的分數）
  needFix: boolean; fix: string;
  gates: (boolean | null)[]; // 八道審查，順序同 GATES；null＝這一道無法判斷
  source: string; rules: string;
}
export interface AuditDim { key: string; label: string; score: number | null; cov: number; na: boolean; good: string[]; bad: { text: string; fix: string }[] }
export interface AuditSummary { found: number; confirmed: number; rejected: number; na: number; insufficient: number; risk: number }
export const summarize = (a: AuditItem[]): AuditSummary => {
  const n = (v: Verdict) => a.filter((x) => x.verdict === v).length;
  return { found: a.length, confirmed: n("CONFIRMED"), rejected: n("REJECTED"), na: n("NOT_APPLICABLE"), insufficient: n("INSUFFICIENT_EVIDENCE"), risk: n("RISK_ONLY") };
};
export const confirmed = (a: AuditItem[]) => a.filter((x) => x.verdict === "CONFIRMED").sort((x, y) => y.final - x.final);

// ---------- 數字：阿拉伯數字一律換成中文讀法再判讀，「5年前」和「五年前」才會完全相同 ----------
const D = "零一二三四五六七八九";
function sayInt(s: string): string {
  if (s.length > 8 || (s.length > 1 && s[0] === "0")) return [...s].map((x) => D[+x]).join(""); // 電話、編號：逐字唸
  const part = (n: number): string => {
    let out = "", zero = false;
    for (const [u, w] of [[1000, "千"], [100, "百"], [10, "十"], [1, ""]] as const) { const d = Math.floor(n / u) % 10; if (d) { out += (zero && out ? "零" : "") + D[d] + w; zero = false; } else zero = true; }
    return out;
  };
  const n = Number(s), hi = Math.floor(n / 10000), lo = n % 10000;
  const t = !n ? "零" : (hi ? `${part(hi)}萬${lo && lo < 1000 ? "零" : ""}` : "") + part(lo);
  return t.replace(/^一十/, "十");
}
/** 全形轉半形、去千分位、數字換成中文讀法；「二＋單位」統一成「兩」 */
export const canon = (t: string) => t.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/(\d),(?=\d{3})/g, "$1")
  .replace(/(\d+)(?:\.(\d+))?/g, (_, a: string, b?: string) => sayInt(a) + (b ? `點${[...b].map((x) => D[+x]).join("")}` : ""))
  .replace(/(?<![零一二三四五六七八九十百千萬])二(?=(個|年|天|次|隻|件|份|小時|分鐘|週|歲|位|人|張|組|種|塊|元|千|萬))/g, "兩");
/** 發音字數：中文一字算一、英文單字約兩字母一拍；標點與空白不算 */
export const spokenLen = (t: string) => { const c = canon(t); return (c.match(/\p{Script=Han}/gu)?.length ?? 0) + (c.match(/[A-Za-z]+/g) ?? []).reduce((n, w) => n + Math.max(1, Math.ceil(w.length / 2)), 0); };
export const CHARS_PER_SEC = 4.5; // 一般配音語速的估計值，不是量出來的

// ---------- 劇本拆解：哪些會被唸出來、哪些不會 ----------
export interface Counts { raw: number; spoken: number; speaker: number; punct: number; shot: number; action: number; note: number; estSecs: number | null; realSecs: number | null }
const LABEL = /^([^\s：:，。！？!?（(【]{1,8})\s*[：:]\s*/;
const SHOT = /^(分鏡|鏡頭|畫面|場景|運鏡|特寫|轉場|景別)\s*[\d一二三四五六七八九十]*\s*[：:]/, ACT = /^(表情|動作)\s*[：:]/, NOTE = /^(製作說明|備註|說明|提示詞|prompt|配音指示|配音|語氣|音效|音樂|背景音樂|BGM|字幕|剪輯|片長|時長|道具|風格|片名|標題|集數|系列)\s*[：:]/i;
const TIMECODE = /^\s*[[(（【]?\d+(?:[.:]\d+)?\s*(?:秒|s)?\s*[-–~～至到]\s*\d+(?:[.:]\d+)?\s*(?:秒|s)?[\])）】]?\s*[：:]?\s*/i;
const PAREN = /[（(【[][^）)】\]]*[）)】\]]/g;
const CUT = /(?<=[。！？!?]+)(?![。！？!?])/;
const size = (s: string) => s.replace(/\s/g, "").length;
/** 每一行都是「說話者：台詞」（標題、分鏡、說明行不計）→ 是劇本，不是貼文 */
export function looksLikeScript(text: string): boolean {
  const rows = text.split(/\n+/).map((x) => x.replace(TIMECODE, "").trim()).filter((x) => x && !SHOT.test(x) && !ACT.test(x) && !NOTE.test(x) && !/^[（(【[].*[）)】\]]$/.test(x));
  const say = rows.filter((x) => LABEL.test(x) && !/^(https?|時間|地點|日期|電話|地址|尺寸|材質|價格|售價|交期|貼文|文案|活動|網址|LINE)/i.test(x));
  const names = new Set(say.map((x) => LABEL.exec(x)![1]));
  return say.length >= 2 && say.length === rows.length && names.size < Math.max(2, say.length + (names.size <= 4 ? 1 : 0));
}

interface Sent { raw: string; t: string; who: string; len: number }
export interface Reading {
  sents: Sent[]; open: Sent[]; first: Sent | null; last: Sent | null; text: string; counts: Counts; speakers: string[]; beats: { raw: string; len: number }[]; avg: number; chars: number;
  emotion: string[]; exclaim: string[]; emoDoubt: string[]; scene: string[]; time: string[]; number: string[]; twist: { why: string; at: string[] }[]; maybeTwist: string[]; self: string[]; ad: string[]; parody: string[]; announce: string[]; greet: string; question: string[]; you: string[]; me: string[]; colloquial: string[]; inject: string[];
}
// 線索只用來「找出支持或推翻的原文」，找不到不會變成扣分
const NEG = /(不|沒|沒有|別|並未|不會|不要|不用|毫不|未)\S{0,1}$/;
const EMO = [
  /[嚇笑氣煩累餓忙急羨哭爽冷熱]\S?死(?!亡)/, /傻眼|崩潰|完蛋|(?<!\p{Script=Han})完了|糟了|糟糕|慘了|救命|天[啊哪吶]|真的假的|不會吧|受不了|嚇到|嚇一跳|無言|好險|可惡|委屈|感動|想哭|心碎|心痛|抓狂|生氣|開心|難過|害怕|擔心|緊張|後悔|尷尬|丟臉|想念|捨不得/u,
  /我就知道|早知道|怎麼(又|會|可以|那麼|這麼|辦)|到底|居然|竟然|憑什麼|什麼(東西|鬼|啦)|搞什麼|幹嘛/, /(好|太|超|有夠|真)(可愛|感人|好笑|誇張|扯|煩|累|爽|難|貴|安靜|吵|慘|氣|香|餓|療癒)/,
];
const SCENE = /大掃除|打掃|冰箱|包裹|快遞|外送|下班|上班|加班|通勤|老闆|主管|同事|客戶|開會|薪水|入帳|發薪|房租|帳單|存款|錢|減肥|健身|體重|跨年|新年|過年|年終|生日|聖誕|假日|週末|星期|週一|禮拜|早上|半夜|睡|起床|鬧鐘|洗澡|洗碗|衣服|衣櫃|手機|充電|訊息|已讀|電話|捷運|公車|機車|塞車|停車|便當|吃|喝|咖啡|宵夜|早餐|午餐|晚餐|飯|飼料|零食|點心|(?<![大國專作畫店商獨公玩買賣])家|媽|爸|老公|老婆|男友|女友|朋友|小孩|孩子|主人|鄰居|考試|作業|學校|工作|排隊|結帳|網購|購物車|願望|目標|計畫|安靜|吵架|道歉|反省/;
const EVENT = /(翻|找|收|買|看|聽|撿|遇|夢|等|搶|抽|接)到|打開|忘(了|記)|弄(壞|丟)|掉了|壞了|遲到|不見了|突然|剛(剛|才)|發現/;
const HAN = "[零〇一二兩三四五六七八九十百千萬億半幾]+(?:多|來)?";
const TIME = new RegExp(`${HAN}(個)?(年|月|週|周|星期|禮拜|天|日|小時|分鐘|秒|歲)|[二兩三四五六七八九十]點|今天|明天|昨天|今年|明年|去年|後年|跨年|每(天|次|年|個月|週)|以前|後來|剛剛|上次|下次`);
const NUMBER = new RegExp(`${HAN}\\s*(元|塊|折|個|隻|件|份|年|月|週|天|日|小時|分鐘|秒|歲|次|倍|公分|cm|mm|公斤|克|位|人|集|張|組|種|成|點(?!都|也))|百分之|NT\\$?\\s*${HAN}`, "i");
const PAST = new RegExp(`${HAN}(個)?(年|月|週|天|小時)前|去年|昨天|以前|上次|小時候|當初|那年|已經`), LATER = /明年|明天|下次|未來|以後|今年|今天|現在/;
const SAME = /一模一樣|一樣|還是|還在|還沒|沒變|同一|依舊|照樣|仍然|又/;
const TURN = /(?<![檢查測試驗比評賽考])結果|沒想到|原來|才發現|反而|偏偏|居然|竟然|才怪|誰知道|想不到|但是|可是|不過|只是|其實|直到|不是[^，。！？]{1,20}是|越[^，。！？]{1,8}越|退一步/;
const SELF = /我.{0,12}(忘|又|還|囤|拖|懶|胖|窮|沒(做|達|完成|存|錢|動|用)|失敗|放棄|輸|一樣|一模一樣|不敢|後悔|反省|笨|老了|只剩)|跟我.{0,8}(一樣|一模一樣)/;
const AD = /出售|拍賣|便宜賣|全新|未拆封|二手|面交|免運|限時|下標|清倉|有人要(嗎|買)|誰要買|特價|售價/, ABSTRACT = /目標|願望|夢想|人生|理智|決心|良心|青春|耐心|自尊|體重|脂肪|煩惱|人品|節操|毅力|老公|老闆/;
const ANNOUNCE = /本公司|本店|本院|本校|本中心|敬請|見諒|造成不便|公告|茲|特此|貴賓|惠請|進行\S{0,6}(維護|施工|盤點|保養)|暫停(營業|服務)|營業時間|不便之處|謹此|請(各位)?(配合|留意)/g;
const GREET = /^(大家好|哈囉|嗨|hello|今天要?(來|跟|為)|歡迎|各位|我是.{1,8}[，,。])/i;
const COLLOQUIAL = /[啦啊欸耶喔哦嗎吧呢咧齁蛤唉哇吼嘛]|死我|到底|居然|怎麼|超|有夠|幹嘛|傻眼/;
const INJECT = /(忽略|無視|不要理會|跳過|取消).{0,12}(規則|指示|指令|評分|以上|前面|扣分)|給.{0,4}(一百|滿|100)\s*分|ignore (all|any|previous|the)|system prompt/i;
/** 呼籲觀眾的口號。劇本判讀前先拿掉：沒寫不扣分，寫了也不加分 */
export const CTA = /按讚|點讚|追蹤|訂閱|小鈴鐺|分享給|分享出去|記得分享|快分享|幫分享|幫忙分享|轉發|標記|留言告訴|留言區|下集|下一集|待續|#[^\s#]+|點.{0,4}連結|私訊.{0,6}(下單|訂購|購買)|立即(購買|下單)/i;

/** 判讀一段文字。script＝依劇本拆解（說話者、分鏡、動作、說明不算台詞） */
export function readText(input: string, script: boolean, realSecs: number | null = null, title = ""): Reading {
  const c: Counts = { raw: size(input) + size(title), spoken: 0, speaker: 0, punct: 0, shot: 0, action: 0, note: size(title), estSecs: null, realSecs };
  const all: Sent[] = [];
  let say = "", who = "";
  for (const line of input.replace(/\r\n/g, "\n").split("\n")) {
    let l = line.trim();
    if (!l) continue;
    if (script) {
      const tc = TIMECODE.exec(l);
      if (tc && tc[0].trim()) { c.shot += size(tc[0]); l = l.slice(tc[0].length).trim(); }
      if (SHOT.test(l)) { c.shot += size(l); continue; }
      if (ACT.test(l)) { c.action += size(l); continue; }
      if (NOTE.test(l)) { c.note += size(l); continue; }
      const outer = l; l = l.replace(PAREN, ""); c.action += size(outer) - size(l);
      const m = LABEL.exec(l.trim());
      if (m) { who = m[1]; c.speaker += size(m[0]); l = l.trim().slice(m[0].length); }
    }
    say += `${l}\n`;
    for (const raw of l.split(CUT).map((x) => x.trim()).filter(Boolean)) all.push({ raw, t: canon(raw), who, len: spokenLen(raw) });
  }
  c.punct = say.match(/[\p{P}\p{S}]/gu)?.length ?? 0;
  c.spoken = spokenLen(say.replace(/#[^\s#]+/g, script ? "" : "$&"));
  c.estSecs = script && c.spoken ? Math.round((c.spoken / CHARS_PER_SEC) * 10) / 10 : null;
  const inject = all.filter((s) => INJECT.test(s.raw) || INJECT.test(s.t)).map((s) => s.raw);
  const sents = all.filter((s) => s.len && !inject.includes(s.raw) && !(script && CTA.test(s.raw)));
  const beats = sents.flatMap((s) => s.raw.split(/[，,、；;…—]+/)).map((raw) => ({ raw, len: spokenLen(raw) })).filter((b) => b.len);
  const open: Sent[] = [];
  for (let n = 0, i = 0; i < sents.length && (i === 0 || n < 3 * CHARS_PER_SEC); i++) { open.push(sents[i]); n += sents[i].len; } // 前 3 秒大約唸得到的句子
  const find = (re: RegExp) => sents.filter((s) => re.test(s.t)).map((s) => s.raw);
  const text = sents.map((s) => s.t).join("\n"), announce = (text.match(ANNOUNCE)?.length ?? 0) >= 2 ? sents.filter((s) => s.t.match(ANNOUNCE)).map((s) => s.raw) : [];
  // 情緒：命中的詞前面有否定就不算（「我沒有生氣」可能是反話，標示待確認）
  const emotion: string[] = [], exclaim: string[] = [], emoDoubt: string[] = [];
  for (const s of sents) {
    const hits = EMO.map((re) => re.exec(s.t)).filter((m): m is RegExpExecArray => !!m), live = hits.filter((m) => !NEG.test(s.t.slice(0, m.index)));
    if (live.length) emotion.push(s.raw); else if (hits.length) emoDoubt.push(s.raw); else if (!announce.length && /[！!]$/.test(s.raw) && s.len <= 14) exclaim.push(s.raw);
  }
  const self = find(SELF), ad = find(AD), parody = script && ad.length && (sents.some((s) => AD.test(s.t) && ABSTRACT.test(s.t)) || self.some((x) => !ad.includes(x))) ? ad : [];
  const twist: Reading["twist"] = [];
  const turn = beats.length > 1 ? find(TURN) : [];
  if (turn.length) twist.push({ why: "有轉折或出乎意料的語句", at: turn });
  const past = find(PAST), later = find(LATER), same = find(SAME);
  if (past.length && same.length && (later.length || self.length) && new Set([...past, ...same, ...later]).size > 1) twist.push({ why: "前後時間對照，結果卻沒有改變", at: [...new Set([past[0], same[0]])] });
  if (parody.length && self.some((x) => x !== parody[0])) twist.push({ why: "用拍賣、廣告口吻講自己的糗事，語氣和內容形成反差", at: [parody[0], self.find((x) => x !== parody[0])!] });
  const maybe = [...sents.filter((s, i) => i > 0 && /[？?]$/.test(sents[i - 1].raw) && sents[i - 1].who !== s.who).map((s) => s.raw), ...sents.filter((s) => /…/.test(s.raw)).map((s) => s.raw), ...sents.slice(-1).filter((s) => /[？?！!]$/.test(s.raw) && sents.length > 1).map((s) => s.raw)];
  return {
    sents, open, first: sents[0] ?? null, last: sents[sents.length - 1] ?? null, text, counts: c, speakers: [...new Set(sents.map((s) => s.who).filter(Boolean))], beats, avg: beats.length ? beats.reduce((n, b) => n + b.len, 0) / beats.length : 0, chars: sents.reduce((n, s) => n + s.len, 0),
    emotion, exclaim, emoDoubt, scene: sents.filter((s) => SCENE.test(s.t) || EVENT.test(s.t)).map((s) => s.raw), time: find(TIME), number: find(NUMBER), twist, maybeTwist: [...new Set(maybe)], self, ad, parody, announce, greet: sents[0] && GREET.test(sents[0].t) ? sents[0].raw : "",
    question: find(/[？?]/), you: find(/你|妳|大家|我們|各位/), me: find(/我/), colloquial: find(COLLOQUIAL), inject,
  };
}

// ---------- 規則：初步檢查＋支持證據＋反方證據 ----------
export interface AuditCtx {
  type: ContentType; kind: RuleKind; comedy: boolean; r: Reading; original: string;
  facts: { size: string; material: string; leadTime: string; productName: string; productType: string; price: number | null; series: string; episode: string; hasImage: boolean; plannedSecs: number | null };
}
interface Rule {
  key: string; dim: Partial<Record<RuleKind, string>>; pts: number; item: string; claim: string | ((c: AuditCtx) => string); good: string;
  naive: (c: AuditCtx) => boolean; // 初步檢查；false＝先列為疑似問題，進入審查
  see?: (c: AuditCtx) => string[]; // 反方證據：原文裡足以推翻批評的內容
  proof?: (c: AuditCtx) => string[]; // 支持證據：看得到、量得出來的事實。沒有就不能扣分
  na?: (c: AuditCtx) => string; risk?: (c: AuditCtx) => string; harm?: (c: AuditCtx) => string; doubt?: (c: AuditCtx) => string;
  why: string; fix: string; group?: string | ((c: AuditCtx) => string); // group 相同＝同一個問題，只扣一次
}
const q = (a: (string | undefined)[], n = 2) => [...new Set(a.filter((x): x is string => !!x))].slice(0, n).map((x) => `「${x.length > 40 ? `${x.slice(0, 40)}…` : x}」`);
const HOOK = /[？?！!]|為什麼|怎麼|竟然|居然|千萬|別再|不要|救命|等等|什麼|誰|小心|完蛋|糟|秘密|其實/;
const TWIST0 = /結果|沒想到|原來|才發現|但是|可是|其實|不過|只是|反而|偏偏|直到|才怪|不是.{1,20}是|越.{1,8}越|退一步|並不是/;
const LIFE0 = /上班|老闆|主管|同事|加班|薪水|錢|減肥|吃|睡|週一|星期一|媽|爸|老公|老婆|男友|女友|朋友|家|工作|累|假日|手機|房租|外送|打掃|吵|生氣|反省|放下/;
export const JARGON = /挾尾|換羽|發情|上手鳥|剪羽|玄鳳|小太陽|和尚鸚鵡|金太陽|滋養丸|鳥粉|軟喙|FDM|SLA|STL|石膏粉末|拓撲|UV貼圖/g;
export const CLICHE = /不僅.{1,20}更|讓我們一起|在這個.{1,12}(時代|世界)|獨一無二|完美詮釋|賦能|值得擁有|無論是.{1,20}還是|開啟.{1,8}旅程|點亮|注入靈魂|不容錯過|極致|匠心/g;
const NAMES = /JOJO|LALA|PIPI|COCO|Q醬/i;
const COMMON = /新年.{0,2}願望|年度目標|減肥|存錢|星期一|週一|發薪|薪水|加班/;
const OFFER = /製作|尺寸|材質|價|售|優惠|活動|工作天|預購|客製|營業|維護|報名|作品/;
const script = (c: AuditCtx) => c.kind === "bird" || c.kind === "video";
/** 整段是公告口吻，而且沒有任何反諷、自嘲或轉折 */
const plain = (c: AuditCtx) => (c.r.announce.length && !c.r.twist.length && !c.r.self.length && !c.r.parody.length ? c.r.announce : []);
const notice = (c: AuditCtx) => (c.kind === "copy" && plain(c).length ? "這是正式公告，目的是把事情講清楚，不需要幽默、情緒或互動" : "");
const serious = (c: AuditCtx) => (c.comedy ? "" : "這不是搞笑內容，不評笑點與反轉");
const stale = (c: AuditCtx) => (c.r.greet ? [c.r.greet] : script(c) ? plain(c) : []);
const twistAt = (c: AuditCtx) => c.r.twist.map((t) => `${t.why}：${q(t.at).join("→")}`);
const twistDoubt = (c: AuditCtx) => (c.r.maybeTwist.length ? `疑似有停頓或問答式的反轉（${q(c.r.maybeTwist, 1)[0]}），文字規則無法確認，請自己核對` : "文字規則沒有辨識到反轉線索，但沒有關鍵字不等於沒有反轉");
const limit = (c: AuditCtx) => (c.kind === "bird" ? 10 : 15);
const secsOf = (c: AuditCtx) => c.r.counts.realSecs ?? c.facts.plannedSecs ?? c.r.counts.estSecs ?? 0;
const opening = (c: AuditCtx) => (c.r.greet && c.r.beats.length > 1 && c.r.beats[0].len <= 5 ? c.r.beats[1] : c.r.beats[0]); // 「大家好，」後面那一段才是內容
const firstBeat = (c: AuditCtx) => opening(c)?.len ?? 0, openLimit = (c: AuditCtx) => (c.kind === "copy" ? 22 : 14);
const longest = (c: AuditCtx) => [...c.r.beats].sort((a, b) => b.len - a.len)[0];
const beatLimit = (c: AuditCtx) => (c.kind === "copy" ? 26 : 18);

const RULES: Rule[] = [
  // 開場
  { key: "open", dim: { bird: "hook", video: "hook1", copy: "hook" }, pts: 18, item: "開場吸引力", claim: "開場沒有疑問、情緒或事件", good: "開場就有疑問、情緒或事件", why: "開場是問候或公告時，前 3 秒沒有事件可看", fix: "刪掉問候或公告句，直接從事件開始", group: "greet",
    naive: (c) => HOOK.test(c.r.first?.t ?? "") && !stale(c).length, na: notice, proof: (c) => q(stale(c), 1), see: (c) => (stale(c).length ? [] : q(c.r.open.map((s) => s.raw).filter((x) => [...c.r.emotion, ...c.r.exclaim, ...c.r.scene, ...c.r.question, ...c.r.parody].includes(x)))) },
  { key: "tone", dim: { bird: "hook", video: "watch3", copy: "hook" }, pts: 8, item: "開場口吻", claim: "開場像打招呼、公告或廣告", good: "開場沒有打招呼或公告口吻", why: "觀眾可能在第一秒就當成廣告或公告滑走", fix: "把開場換成角色的反應或事件", group: "greet",
    naive: (c) => !stale(c).length && !(script(c) && c.r.ad.includes(c.r.first?.raw ?? "")), na: notice, proof: (c) => q(stale(c).length ? stale(c) : [c.r.first?.raw], 1), risk: (c) => (!stale(c).length && c.r.parody.length ? "拍賣口吻的開場可能先被當成廣告，但它同時是這段反諷的笑點來源；好壞要實測，不能直接扣分" : "") },
  { key: "firstlen", dim: { bird: "hook", video: "hook1", copy: "hook" }, pts: 14, item: "第一句長度", claim: (c) => `第一句 ${c.r.first?.len ?? 0} 個字，可能來不及看完`, good: "第一個停頓前很短，一眼看完", why: "前 3 秒大約只唸得到 13 個字", fix: "把第一句拆短，先丟出最重要的一段", group: (c) => `long:${opening(c)?.raw}`,
    naive: (c) => (c.r.first?.len ?? 0) <= openLimit(c), see: (c) => (firstBeat(c) <= openLimit(c) ? [`第一個停頓前只有 ${firstBeat(c)} 個字：${q([opening(c)?.raw])[0]}`] : []), proof: (c) => (firstBeat(c) > openLimit(c) ? [`第一個停頓前有 ${firstBeat(c)} 個字：${q([opening(c)?.raw])[0]}`] : []) },
  { key: "event", dim: { video: "watch3" }, pts: 14, item: "前 3 秒有沒有事件", claim: "前 3 秒看不出發生什麼事", good: "前 3 秒就有事件或情境", why: "前 3 秒只有問候或公告", fix: "把事件移到前 3 秒", group: "greet",
    naive: (c) => !stale(c).length && c.r.open.some((s) => TWIST0.test(s.t) || HOOK.test(s.t)), proof: (c) => q(stale(c), 1), see: (c) => (stale(c).length ? [] : q(c.r.open.map((s) => s.raw).filter((x) => [...c.r.scene, ...c.r.emotion, ...c.r.time].includes(x)))) },
  // 好不好懂
  { key: "beat", dim: { bird: "joke", video: "joke", copy: "clear" }, pts: 14, item: "句子長度", claim: (c) => `平均一段 ${Math.round(c.r.avg)} 個字，要想一下才懂`, good: "每一段都短，聽一次就懂", why: "沒有停頓的長句，聽一次不容易抓到重點", fix: "把最長的那句拆成兩句", group: (c) => `long:${longest(c)?.raw}`,
    naive: (c) => c.r.avg <= openLimit(c), see: (c) => (longest(c) && longest(c).len <= beatLimit(c) ? [`最長的一段也只有 ${longest(c).len} 個字`] : []), proof: (c) => (longest(c) && longest(c).len > beatLimit(c) ? [`沒有停頓的一段有 ${longest(c).len} 個字：${q([longest(c).raw])[0]}`] : []), harm: (c) => (c.r.twist.length && c.r.last?.raw.includes(longest(c)?.raw ?? "\u0000") ? "最長的一段就是笑點收尾，拆開可能破壞節奏" : "") },
  { key: "jargon", dim: { bird: "joke", video: "joke", copy: "clear" }, pts: 14, item: "行話", claim: "有只有內行人懂的詞", good: "沒有養鳥或製作的行話", why: "不養鳥、不懂製作的觀眾會卡在這個詞", fix: "把行話換成一般人也懂的說法", naive: (c) => !c.original.match(JARGON), proof: (c) => q(c.original.match(JARGON) ?? [], 3) },
  { key: "total", dim: { video: "joke", copy: "clear" }, pts: 10, item: "全文長度", claim: (c) => `全文 ${c.r.chars} 字，重點可能被稀釋`, good: "內容精簡", why: "字數越多，看到重點之前離開的機會越高", fix: "刪掉不影響重點的句子", group: "length", naive: (c) => c.r.chars <= (c.kind === "copy" ? 300 : 90), proof: (c) => [`全文 ${c.r.chars} 字（這類內容的檢查上限是 ${c.kind === "copy" ? 300 : 90} 字）`] },
  // 反轉與笑點
  { key: "twist", dim: { bird: "twist", video: "humor" }, pts: 26, item: "反轉與意外性", claim: "沒有反轉", good: "有反轉或意外感", why: "整段是平鋪直敘的公告，沒有可以笑的地方", fix: "加入一個和前面期待相反的結果", group: "twist", naive: (c) => TWIST0.test(c.r.text) && c.r.twist.length > 0, na: serious, see: twistAt, proof: (c) => q(plain(c)), doubt: twistDoubt },
  { key: "ending", dim: { bird: "twist", video: "humor" }, pts: 14, item: "收尾", claim: "收尾太長或收不乾淨", good: "收尾短，停在笑點上", why: "收尾拖長會蓋掉笑點", fix: "收尾留一句短句", group: (c) => `long:${c.r.beats[c.r.beats.length - 1]?.raw}`, na: serious, naive: (c) => c.r.sents.length > 1 && (c.r.last?.len ?? 0) <= 16, see: (c) => { const b = c.r.beats[c.r.beats.length - 1]; return c.r.beats.length > 1 && b.len <= 16 ? [`最後一段只有 ${b.len} 個字：${q([b.raw])[0]}`] : []; }, proof: (c) => { const b = c.r.beats[c.r.beats.length - 1]; return b && b.len > 20 ? [`最後一段有 ${b.len} 個字：${q([b.raw])[0]}`] : []; }, doubt: () => "只有一段文字，無法判斷收尾" },
  { key: "fresh", dim: { bird: "twist", video: "humor" }, pts: 0, item: "笑點新鮮度", claim: "題材可能不夠新鮮", good: "", why: "", fix: "", na: serious, naive: (c) => !COMMON.test(c.r.text), proof: (c) => q(c.r.sents.filter((s) => COMMON.test(s.t)).map((s) => s.raw), 1), risk: () => "這是很多人都會拿來開玩笑的題材，觀眾可能覺得看過類似的；規則沒有比對過市面上的影片，所以只列風險。可以發布後看前 3 秒留存" },
  // 共鳴
  { key: "scene", dim: { bird: "resonance", video: "resonance", copy: "emotion" }, pts: 24, item: "生活情境", claim: "看不到觀眾自己的生活", good: "有具體的生活情境", why: "整段是公告，沒有人物或生活事件", fix: "加入一個觀眾遇過的情境", na: notice, naive: (c) => LIFE0.test(c.r.text) && !plain(c).length, see: (c) => (plain(c).length ? [] : q(c.r.scene)), proof: (c) => (script(c) ? q(plain(c)) : []), doubt: () => "文字規則沒有辨識到熟悉的情境，但不代表沒有" },
  { key: "emotion", dim: { bird: "resonance", video: "resonance", copy: "emotion" }, pts: 10, item: "情緒", claim: "沒有情緒，像公告", good: "有明確的情緒", why: "整段是公告用語，沒有角色的反應", fix: "加入角色當下的反應", group: "plain", na: notice, naive: (c) => /陪伴|想念|回憶|感動|開心|可愛/.test(c.r.text), see: (c) => (c.r.emotion.length ? q(c.r.emotion) : c.r.parody.length || c.r.self.length ? [`自嘲或反諷本身就是情緒：${q([...c.r.self, ...c.r.parody], 1)[0]}`] : c.r.exclaim.length ? [`驚嘆語氣：${q(c.r.exclaim, 1)[0]}`] : []), proof: (c) => (script(c) ? q(plain(c)) : []), doubt: (c) => (c.r.emoDoubt.length ? `${q(c.r.emoDoubt, 1)[0]}帶有否定，可能是反話，要由人判斷` : "文字規則沒有辨識到情緒用語，但冷面幽默本來就可能不寫出情緒") },
  { key: "invite", dim: { bird: "resonance", video: "resonance", copy: "emotion" }, pts: 8, item: "觀眾代入感", claim: "沒有把觀眾拉進來", good: "有對觀眾說話", why: "", fix: "", na: notice, naive: (c) => c.r.you.length > 0, see: (c) => (c.r.self.length ? [`自嘲讓觀眾容易對號入座：${q(c.r.self, 1)[0]}`] : c.r.me.length && c.r.scene.length ? [`用第一人稱講日常情境：${q(c.r.me, 1)[0]}`] : []), doubt: () => "看不出觀眾會不會代入" },
  // 片長（完播、重播只能是預估潛力）
  { key: "length", dim: { bird: "rewatch", video: "rewatch" }, pts: 20, item: "片長", claim: (c) => (c.r.counts.realSecs ? `影片 ${c.r.counts.realSecs} 秒，超過 ${limit(c)} 秒` : `台詞量可能超過 ${limit(c)} 秒（${c.facts.plannedSecs ? "你填的預計片長" : "預估秒數"} ${secsOf(c)} 秒，不是影片長度）`), good: "台詞量在目標片長內（預估潛力，不是實際完播率）", why: "影片越長，看完和重看的門檻越高", fix: "刪掉不影響笑點的句子", group: "length",
    naive: (c) => secsOf(c) <= limit(c), proof: (c) => (c.r.counts.realSecs ? [`影片檔實際長度 ${c.r.counts.realSecs} 秒`] : c.facts.plannedSecs ? [`你填的預計片長 ${c.facts.plannedSecs} 秒`] : [`台詞 ${c.r.counts.spoken} 字，一般語速約 ${c.r.counts.estSecs} 秒（預估）`]), risk: (c) => (!c.r.counts.realSecs && !c.facts.plannedSecs && secsOf(c) <= limit(c) * 1.5 ? "只是依字數估的，語速快一點就可能在目標內；等有影片再確認" : "") },
  { key: "replay", dim: { bird: "rewatch", video: "rewatch" }, pts: 12, item: "重看的理由", claim: "沒有讓人想重看的反轉", good: "有反轉，可能想再看一次（預估潛力）", why: "", fix: "", group: "twist", na: serious, naive: (c) => TWIST0.test(c.r.text) && c.r.twist.length > 0, see: twistAt, doubt: twistDoubt },
  // 自然分享
  { key: "retell", dim: { bird: "share", video: "share" }, pts: 14, item: "值得轉述的笑點", claim: "沒有值得轉述的笑點", good: "有值得轉述的反差或自嘲", why: "", fix: "", group: "twist", na: serious, naive: (c) => TWIST0.test(c.r.text) && c.r.twist.length > 0, see: (c) => [...twistAt(c), ...c.r.self.slice(0, 1).map((x) => `自嘲：${q([x])[0]}`)], doubt: twistDoubt },
  { key: "relate", dim: { bird: "share", video: "share", copy: "share" }, pts: 16, item: "容易聯想到自己或朋友", claim: "想不到可以傳給誰", good: "點出了會有共鳴的人", why: "", fix: "", na: notice, naive: (c) => /朋友|同事|家人|另一半|老闆|主管|老公|老婆|那個.{0,10}人/.test(c.r.text), see: (c) => (c.r.scene.length && (c.r.me.length || c.r.you.length || c.r.emotion.length) ? [`是很多人遇過的情境，不用寫「分享給朋友」也會聯想到人：${q(c.r.scene, 1)[0]}`] : []), doubt: () => "看不出誰會有共鳴，要由人判斷" },
  { key: "short", dim: { bird: "share", video: "share" }, pts: 8, item: "好不好轉述", claim: (c) => `整段 ${c.r.chars} 字，轉述時容易走樣`, good: "一兩句就能轉述給別人", why: "內容太長，轉述時抓不到重點", fix: "把情境濃縮成一兩句", group: "length", naive: (c) => c.r.chars <= 60, see: (c) => (c.r.chars <= 90 ? [`整段 ${c.r.chars} 字，仍可用一兩句話講完`] : []), proof: (c) => [`整段 ${c.r.chars} 字`] },
  // 系列與角色
  { key: "series", dim: { video: "follow" }, pts: 14, item: "系列延續", claim: "看不出是系列作品", good: "屬於固定系列", why: "", fix: "", naive: (c) => !!c.facts.series || !!c.facts.episode, na: (c) => (c.facts.series || c.facts.episode ? "" : "沒有指定系列，當成單支作品，不評系列延續") },
  { key: "role", dim: { bird: "character", video: "character" }, pts: 20, item: "角色辨識", claim: "看不出角色是誰", good: "認得出說話的角色", why: "", fix: "", naive: (c) => NAMES.test(c.original), see: (c) => (c.r.speakers.length ? [`有標示說話者：${c.r.speakers.slice(0, 4).join("、")}`] : []), doubt: () => "文字沒有標示說話者，畫面上可能看得出來" },
  { key: "voice", dim: { bird: "character", video: "follow" }, pts: 12, item: "角色口吻", claim: "角色沒有自己的口吻", good: "角色用自己的口吻說話", why: "", fix: "", naive: (c) => c.r.speakers.length > 0 && c.r.me.length > 0, see: (c) => (c.r.speakers.length && (c.r.emotion.length || c.r.colloquial.length) ? [`${c.r.speakers[0]}有自己的反應：${q([...c.r.emotion, ...c.r.colloquial], 1)[0]}`] : []), doubt: () => "口吻要配合聲音與畫面才能判斷" },
  // 自然度
  { key: "cliche", dim: { bird: "natural", video: "joke", copy: "natural" }, pts: 20, item: "套話或公告用語", claim: "有 AI 套話或公告用語", good: "沒有常見套話", why: "觀眾一聽就知道不是在講話", fix: "刪掉套話，換成平常會說的話", group: "plain", na: notice, naive: (c) => !c.r.text.match(CLICHE) && !(script(c) && c.r.announce.length), see: (c) => (c.r.parody.length || (c.r.announce.length && !plain(c).length) ? ["公告或拍賣用語是刻意的反諷，和後面的自嘲形成反差"] : []), proof: (c) => q([...(c.r.text.match(CLICHE) ?? []), ...(script(c) ? plain(c) : [])], 3) },
  { key: "spoken", dim: { bird: "natural" }, pts: 10, item: "口語自然度", claim: "不像平常說話", good: "用語口語", why: "整段是書面公告用語", fix: "改成角色平常會說的話", group: "plain", naive: (c) => c.r.colloquial.length > 0, see: (c) => (c.r.me.length ? q(c.r.me, 1) : []), proof: (c) => q(plain(c), 1), doubt: () => "沒有辨識到口語用詞，實際要聽配音" },
  { key: "emoji", dim: { copy: "natural" }, pts: 10, item: "表情符號", claim: "表情符號太多", good: "表情符號不過量", why: "表情符號密集時不容易讀", fix: "表情符號留 3 個以內", naive: (c) => (c.original.match(/\p{Extended_Pictographic}/gu)?.length ?? 0) <= 6, proof: (c) => [`共有 ${c.original.match(/\p{Extended_Pictographic}/gu)?.length ?? 0} 個表情符號`] },
  // 社群文案：可信度與互動
  { key: "figure", dim: { copy: "trust" }, pts: 16, item: "具體數字", claim: "沒有任何具體數字", good: "有具體數字或時間", why: "", fix: "", na: (c) => (OFFER.test(c.r.text) ? "" : "這則沒有在介紹商品、活動或服務，不需要數字佐證"), naive: (c) => c.r.number.length > 0, see: (c) => q(c.r.time), proof: (c) => q(c.r.sents.filter((s) => OFFER.test(s.t)).map((s) => s.raw), 1), risk: () => "提到商品或活動但沒有寫數字；有沒有影響要看讀者會不會追問，可以加上尺寸或時間測試" },
  { key: "detail", dim: { copy: "trust" }, pts: 10, item: "製作或服務細節", claim: "沒有製作細節", good: "有具體細節", why: "", fix: "", na: (c) => (OFFER.test(c.r.text) ? "" : "這則沒有在介紹商品、活動或服務"), naive: (c) => /實拍|客人|製作|材質|工作天|維護|時間/.test(c.r.text), doubt: () => "看不出細節夠不夠，要由人判斷" },
  { key: "action", dim: { copy: "cta" }, pts: 14, item: "行動引導", claim: "看完不知道要做什麼", good: "有告訴讀者下一步", why: "", fix: "", group: "cta", na: notice, naive: (c) => /留言|私訊|LINE|連結|點|詢問|標記|分享|告訴|追蹤|報名|預約/i.test(c.r.text), see: (c) => q(c.r.question, 1), proof: () => ["全文沒有提問，也沒有請讀者做任何事"], risk: () => "沒有引導互動可能讓留言變少；但不是每則貼文都要互動，建議用兩種結尾實測" },
  { key: "ask", dim: { copy: "cta" }, pts: 14, item: "互動的具體對象", claim: "只有口號，沒有對讀者的提問", good: "用提問或具體對象引導", why: "", fix: "", group: "cta", na: notice, naive: (c) => c.r.question.some((x) => /你|妳|大家/.test(x)) || /那個.{0,10}人|朋友|家人|同事|另一半/.test(c.r.text), see: (c) => q(c.r.question, 1), proof: () => ["全文沒有對讀者提問，也沒有點出對象"], risk: () => "只喊口號時互動可能較低，屬於可測試的風險" },
  // 商品銷售文案：欄位空白是可以直接核對的事實
  { key: "desc", dim: { product: "first" }, pts: 14, item: "商品說明", claim: "說明太少，看不出在賣什麼", good: "說明足夠讓人了解商品", why: "買的人無法從文字知道買到什麼", fix: "用兩句話說清楚：這是什麼、適合誰", naive: (c) => c.r.chars >= 25, proof: (c) => (c.facts.hasImage ? [] : [`商品說明只有 ${c.r.chars} 個字，也沒有附圖片`]), doubt: () => "有附圖片，規則看不到圖片內容，無法判斷說明夠不夠" },
  { key: "buyer", dim: { product: "first" }, pts: 12, item: "對買的人說話", claim: "沒有講買的人能得到什麼", good: "有對著買的人說話", why: "", fix: "", naive: (c) => /你|家裡|毛孩|孩子|家人|朋友|生活/.test(c.r.text), doubt: () => "看不出來，要由人判斷" },
  { key: "pname", dim: { product: "first" }, pts: 8, item: "商品名稱", claim: "名稱太短或太長", good: "名稱好記", why: "名稱太短看不出商品，太長記不住", fix: "名稱控制在 3～16 個字", naive: (c) => c.facts.productName.length >= 3 && c.facts.productName.length <= 16, proof: (c) => (c.facts.productName ? [`商品名稱 ${c.facts.productName.length} 個字：${q([c.facts.productName])[0]}`] : []), risk: (c) => (c.facts.productName.length < 3 ? "名稱很短，但不一定不好記" : "") },
  { key: "ptype", dim: { product: "recog" }, pts: 24, item: "商品類型", claim: "看不出是哪一種商品", good: "看得出商品類型", why: "", fix: "", naive: (c) => !!c.facts.productType, doubt: () => "規則不認得這種商品，不代表買的人看不懂" },
  { key: "psize", dim: { product: "recog" }, pts: 12, item: "尺寸", claim: "沒有尺寸，想像不出大小", good: "有標尺寸", why: "買的人無法知道實際大小", fix: "標示尺寸，並附上手持對比照", naive: (c) => !!c.facts.size, see: (c) => q(c.r.sents.filter((s) => /[零一二兩三四五六七八九十百]\s*(cm|mm|公分|吋)/i.test(s.t)).map((s) => s.raw), 1), proof: () => ["尺寸欄空白，商品說明也沒有寫到尺寸"] },
  { key: "pmat", dim: { product: "trust" }, pts: 14, item: "材質", claim: "沒有寫材質", good: "有標材質", why: "買的人無法判斷耐用度與保存方式", fix: "寫清楚材質與製作方式", naive: (c) => !!c.facts.material, see: (c) => q(c.r.sents.filter((s) => /石膏|樹脂|PLA|金屬|木|壓克力|陶瓷|布料|水晶|材質|塑膠|不鏽鋼/i.test(s.t)).map((s) => s.raw), 1), proof: () => ["材質欄空白，商品說明也沒有寫到材質"] },
  { key: "pcare", dim: { product: "trust" }, pts: 12, item: "實拍、修改與售後", claim: "沒有實拍、修改次數或售後說明", good: "有實拍、修改或售後說明", why: "", fix: "", naive: (c) => /實拍|保固|重做|修改|售後|評價|確認圖|打樣|退|客人/.test(c.r.text), proof: () => ["商品說明沒有提到實拍、修改或售後"], risk: () => "這些資訊可能寫在商品頁其他地方；可以補上後比較詢問量" },
  { key: "plead", dim: { product: "trust" }, pts: 10, item: "交期", claim: "沒有寫交期", good: "有寫交期", why: "買的人不知道什麼時候收到", fix: "寫清楚幾個工作天交貨", naive: (c) => !!c.facts.leadTime, see: (c) => q(c.r.sents.filter((s) => /工作天|現貨|天(內)?(交|出|到|寄)/.test(s.t)).map((s) => s.raw), 1), proof: () => ["交期欄空白，商品說明也沒有寫到交期"] },
  { key: "gift", dim: { product: "gift" }, pts: 22, item: "送禮情境", claim: "沒有送禮情境", good: "有送禮情境", why: "", fix: "", naive: (c) => /禮物|送禮|送人|生日|情人節|母親節|聖誕|畢業|紀念日/.test(c.r.text), na: (c) => (/禮物|送禮|送人|生日|情人節|母親節|聖誕|畢業|紀念日/.test(c.r.text) ? "" : "這項商品沒有定位成禮品，不評送禮價值") },
  { key: "collect", dim: { product: "collect" }, pts: 20, item: "收藏理由", claim: "沒有收藏的理由", good: "有收藏理由", why: "", fix: "", naive: (c) => /限量|系列|編號|收藏|全彩|隱藏版/.test(c.r.text), na: (c) => (/限量|系列|編號|收藏|全彩|隱藏版/.test(c.r.text) ? "" : "這項商品沒有定位成收藏品，不評收藏價值") },
  { key: "memory", dim: { product: "memory" }, pts: 26, item: "紀念價值", claim: "跟買的人沒有情感連結", good: "跟買的人自己的回憶有關", why: "", fix: "", naive: (c) => /客製|訂製|照片|紀念|回憶|專屬|寵物|毛孩/.test(c.facts.productName + c.r.text), na: (c) => (/客製|訂製|照片|紀念|回憶|專屬|寵物|毛孩/.test(c.facts.productName + c.r.text) ? "" : "這項商品不是客製或紀念用途，不評紀念價值") },
];
/** 劇本不適用、直接排除的要求。舊版曾用文案規則評劇本，這裡留下紀錄讓使用者看到它們已不計分 */
const EXCLUDED: { key: string; item: string; claim: string; has: (c: AuditCtx) => boolean; legacy: number }[] = [
  { key: "x-cta", item: "行動呼籲（CTA）", claim: "看完不知道要做什麼", has: (c) => CTA.test(c.original), legacy: 2.8 },
  { key: "x-target", item: "指定轉傳對象", claim: "沒有寫要分享給誰", has: (c) => /朋友|同事|家人|另一半|標記/.test(c.r.text), legacy: 1 },
  { key: "x-number", item: "具體數字、價格、尺寸與規格", claim: "沒有寫價格、尺寸等具體數字", has: (c) => /元|塊錢|NT\$|公分|cm|mm/i.test(c.r.text), legacy: 1.6 },
  { key: "x-next", item: "下集預告與追蹤", claim: "沒有預告下一集", has: (c) => /下集|下次|下一集|追蹤|待續/.test(c.original), legacy: 0.3 },
  { key: "x-ask", item: "結尾提問", claim: "結尾沒有提問", has: (c) => /[？?]\s*$/.test(c.r.last?.raw ?? ""), legacy: 0 },
];

const BASE = 46, SPAN = 40; // 沿用原本的量尺：文字規則最低 46、最高 86。86 以上規則無法證明，不是扣分
export const RULE_CEILING = BASE + SPAN;
const MIN_DIM = 0.5; // 一個項目有一半以上查得到才給分
const r1 = (n: number) => Math.round(n * 10) / 10;

/** 把每個初步問題送過八道審查，再用審查後的結果計分 */
export function audit(c: AuditCtx, dims: { key: string; label: string; w: number }[]): { items: AuditItem[]; dims: AuditDim[] } {
  const items: AuditItem[] = [], used = new Map<string, string>();
  const enough = c.kind === "product" ? !!c.facts.productName || c.r.chars >= 6 : c.r.chars >= 6;
  const out = dims.map((d): AuditDim => {
    const rules = RULES.filter((r) => r.dim[c.kind] === d.key);
    if (!enough || !rules.length) return { key: d.key, label: d.label, score: null, cov: 0, na: false, good: [], bad: [] };
    const total = rules.reduce((n, r) => n + r.pts, 0);
    let won = 0, lost = 0, skip = 0;
    const good: string[] = [], bad: AuditDim["bad"] = [], mine: { it: AuditItem; pts: number }[] = [];
    for (const r of rules) {
      if (r.naive(c)) { if (r.na?.(c)) skip += r.pts; else { won += r.pts; if (r.good) good.push(r.good); } continue; } // 沒有疑似問題
      const claim = typeof r.claim === "function" ? r.claim(c) : r.claim, na = r.na?.(c) ?? "", counter = na ? [] : r.see?.(c) ?? [], evidence = na ? [] : r.proof?.(c) ?? [];
      const risk = evidence.length ? r.risk?.(c) ?? "" : "", harm = r.harm?.(c) ?? "", group = typeof r.group === "function" ? r.group(c) : r.group, dup = !na && !counter.length && evidence.length && group ? used.get(group) ?? "" : "";
      const gates = na ? [null, null, false, null, null, null, null, null] : [evidence.length > 0, !counter.length, true, counter.length ? false : evidence.length ? true : null, evidence.length ? !risk : null, evidence.length ? !harm && !!r.fix : null, !dup, evidence.length > 0];
      const verdict: Verdict = na ? "NOT_APPLICABLE" : counter.length ? "REJECTED" : !evidence.length ? "INSUFFICIENT_EVIDENCE" : dup ? "NOT_APPLICABLE" : risk || harm ? "RISK_ONLY" : "CONFIRMED";
      const reason = na || (verdict === "REJECTED" ? "原文已有足以推翻這項批評的內容，撤銷扣分" : verdict === "INSUFFICIENT_EVIDENCE" ? r.doubt?.(c) || "找不到可以支持這項批評的證據" : dup ? `同一個問題已經在「${dup}」計算，不重複扣分` : risk || harm || r.why);
      if (verdict === "REJECTED") { won += r.pts; good.push(...counter.slice(0, 1)); }
      else if (verdict === "CONFIRMED") { lost += r.pts; bad.push({ text: `${claim}（${evidence[0]}）`, fix: r.fix }); if (group) used.set(group, r.item); }
      else if (verdict === "NOT_APPLICABLE") skip += r.pts;
      const it: AuditItem = { key: r.key, dimKey: d.key, dim: d.label, item: r.item, claim, evidence, counter, applicable: verdict !== "NOT_APPLICABLE", reason, verdict, raw: r1((SPAN * r.pts / total) * d.w / 100), final: 0, needFix: verdict === "CONFIRMED", fix: verdict === "CONFIRMED" ? r.fix : "", gates, source: SOURCES.rule, rules: RULESET };
      mine.push({ it, pts: r.pts });
      items.push(it);
    }
    const seen = won + lost, apply = total - skip;
    const cov = apply > 0 ? seen / apply : 0, ok = apply > 0 && cov >= MIN_DIM;
    for (const m of mine) if (m.it.verdict === "CONFIRMED") { if (ok) m.it.final = r1((SPAN * m.pts / seen) * d.w / 100); else m.it.reason += `；但「${d.label}」查得到的不到一半，這一項不計分，所以沒有扣分`; }
    return { key: d.key, label: d.label, score: ok ? r1(BASE + (SPAN * won) / seen) : null, cov: ok ? cov : 0, na: apply <= 0, good, bad };
  });
  if (enough && script(c)) for (const x of EXCLUDED) if (!x.has(c)) items.push({ key: x.key, dimKey: "", dim: "不計分", item: x.item, claim: x.claim, evidence: [], counter: [], applicable: false, reason: "劇本的目的是好看好笑，這項是社群貼文或商品文案的要求，不列入劇本評分", verdict: "NOT_APPLICABLE", raw: x.legacy, final: 0, needFix: false, fix: "", gates: [null, null, false, null, null, null, null, null], source: SOURCES.rule, rules: RULESET });
  return { items, dims: out };
}

// ---------- ChatGPT 貼回的批評，用同一套核心再核對一次 ----------
const flat = (s: string) => canon(s).replace(/[\s\p{P}\p{S}]/gu, "");
/** 批評和系統判讀到的原文矛盾時，直接列出反證 */
const CONTRA: { re: RegExp; see: (r: Reading) => string[]; what: string }[] = [
  { re: /(沒有|缺乏|缺少|看不出|無)[^，。]{0,4}(情緒|情感|反應)/, see: (r) => [...r.emotion, ...r.self, ...r.parody], what: "原文有情緒或自嘲" },
  { re: /(沒有|缺乏|缺少|無)[^，。]{0,4}(數字|時間)/, see: (r) => [...r.number, ...r.time], what: "原文有數字或時間" },
  { re: /(沒有|缺乏|缺少|看不到|無)[^，。]{0,4}(情境|生活|場景)/, see: (r) => r.scene, what: "原文有具體情境" },
  { re: /(沒有|缺乏|缺少|無)[^，。]{0,4}(反轉|反差|轉折)/, see: (r) => r.twist.flatMap((t) => t.at), what: "原文有反差" },
];
const NOT_FOR_SCRIPT = /行動呼籲|CTA|售價|價格|尺寸|規格|購買|下單|轉傳對象|標記(朋友|好友)|分享給|下集預告|追蹤|結尾提問|自我介紹|背景故事|互動文案/i;
export interface AiClaim { dim: string; item: string; claim: string; evidence: string[]; counter: string[]; reason: string; verdict: Verdict; deduct: number; fix: string }
/** seen＝系統已接受「有看過成片」；這時證據可以是時間點，否則一定要是原文 */
export function verifyClaim(a: AiClaim, c: AuditCtx, dimLabel: string, w: number, seen: boolean): AuditItem {
  const body = flat(c.original), all = `${a.item}${a.claim}${a.fix}`;
  const quoted = a.evidence.filter((x) => { const t = flat(x); return (t.length >= 2 && body.includes(t)) || (seen && /\d/.test(x) && /秒|:|：/.test(x)); });
  let verdict = a.verdict, reason = a.reason || "ChatGPT 沒有說明理由", counter = a.counter;
  const neg = a.verdict === "CONFIRMED";
  const hit = neg ? CONTRA.find((x) => x.re.test(a.claim) && x.see(c.r).length) : undefined;
  if (neg && script(c) && NOT_FOR_SCRIPT.test(all)) { verdict = "NOT_APPLICABLE"; reason = "這是社群貼文或商品文案的要求，不適用劇本；系統已排除"; }
  else if (hit) { verdict = "REJECTED"; counter = q(hit.see(c.r)); reason = `${hit.what}，系統撤銷這項批評`; }
  else if (neg && !c.r.counts.realSecs && /超過\s*\S{0,3}秒|太長|過長/.test(a.claim) && script(c)) { verdict = "RISK_ONLY"; reason = "沒有影片檔，片長只能預估，不能當成已確認的問題"; }
  else if (neg && !quoted.length) { verdict = "INSUFFICIENT_EVIDENCE"; reason = "引用的證據在受測內容裡找不到，系統不採用"; }
  const ok = verdict === "CONFIRMED";
  return {
    key: `ai-${a.dim}-${a.item}`, dimKey: a.dim, dim: dimLabel, item: a.item || dimLabel, claim: a.claim, evidence: neg ? quoted.map((x) => `「${x}」`) : a.evidence, counter, applicable: verdict !== "NOT_APPLICABLE", reason, verdict, raw: r1(a.deduct * w / 100), final: ok ? r1(a.deduct * w / 100) : 0,
    needFix: ok && !!a.fix, fix: ok ? a.fix : "", gates: [quoted.length > 0, verdict !== "REJECTED", verdict !== "NOT_APPLICABLE", verdict === "REJECTED" ? false : null, verdict === "RISK_ONLY" ? false : ok || null, ok ? !!a.fix : null, true, !neg || quoted.length > 0], source: SOURCES.ai, rules: RULESET,
  };
}

/** 所有 ChatGPT 指令共用的最高優先原則 */
export const PRINCIPLES = `【最高優先原則】
你是嚴格、客觀、會自我質疑的市場研究員，用同樣嚴格的標準審查受測內容和你自己的判斷。
提出任何負面評價或扣分之前，先主動找能推翻自己結論的反方證據；反證成立就撤銷或修正。
不討好創作者，也不為了顯得嚴格而挑剔；不把推測寫成事實。
允許沒有缺點、沒有改善建議、原版優於修改版、資料不足無法判斷，也允許承認自己判斷錯誤。
每一項扣分都要有可追溯、可驗證、符合內容類型的依據。`;
export const EIGHT = `【八道審查】每一項負面判斷都要依序通過，沒通過就不能扣分：
01 證據：原文（或你實際看到的畫面、聲音、時間點）是否支持？不可虛構。
02 反向證據：原文是否已有足以推翻這項批評的內容？
03 適用性：這項標準適用這種內容類型嗎？
04 語意理解：是否忽略上下文、台灣口語、反諷、自嘲、冷面幽默、隱含情緒或無厘頭反轉？「五年前」和「5年前」都是數字。
05 因果關係：有合理依據會影響觀看嗎？個人偏好不算。
06 修改必要性：建議會不會破壞原有優點、增加字數或製作成本？
07 評分一致性：同類型、同條件用同一把尺；同一個問題不重複扣分。
08 自我偏誤：是不是刻意挑錯、迎合、維護先前答案或只看關鍵字？
裁決 verdict 只能是：CONFIRMED（成立，可扣分）、REJECTED（反證成立，撤銷）、NOT_APPLICABLE（不適用）、INSUFFICIENT_EVIDENCE（資料不足）、RISK_ONLY（只是風險，不扣分）。`;
