import { NextResponse } from "next/server";
import { buildPrompt, cleanInput, dimsOf, domainOf, EmptySample, kindOf, postOf, postModel, postScore, filmComplete, modelById, retest, type Result, type VariantResult, fingerprintText, LEVELS, mainResult, METHOD_LABEL, MODE_LABEL, MODELS, parsePaste, PLAN_SIZE, REWRITE_FIELD, REWRITE_HOW, ROAST_SIZE, SAMPLING_LABEL, runRule, shortReason, sourceLine, STAGES, FILM_DIMS, type IndexRow, type Project, type Version } from "@/lib/market";
import { TYPE_LABEL, VERDICTS } from "@/lib/marketAudit";
import { isMarketFile } from "@/lib/marketFiles";
import { marketGuard } from "@/lib/marketGuard";
import { addPilots, Busy, DIR, findPilot, isId, loadIndex, loadPersonas, loadProject, locked, pilotDiff, saveIndex, savePersonas, saveProject, sha, type MarketIndex } from "@/lib/marketStore";
import { ACTUALS, adviceFor, buildTracked, cellText, PLATFORM_NAME, videosOf } from "@/lib/marketVerify";
import { expandPersonas, FIELDS, inSegments, isStrict, parsePersonas, quotaDiff, sample, segmentCounts } from "@/lib/personas";
import { openPrivate } from "@/lib/privateStore";
import { loadReels } from "@/lib/reelStore";
import { WIN_LABEL, WINDOWS, type Win } from "@/lib/reels";
import { readXlsx, writeXlsx } from "@/lib/xlsx";
import { emptyYtStore, mustPurge } from "@/lib/youtube";
import { loadYt } from "@/lib/youtubeStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
class Bad extends Error {}
const fail = (e: unknown) => {
  if (e instanceof Busy) return bad(e.message, 409);
  if (e instanceof Bad) return bad(e.message);
  console.error("Market room error", e);
  return bad("處理失敗，請再試一次", 500);
};

// 既有平台資料：唯讀，不觸發任何同步。讀不到就回報，不當成沒有影片
async function platforms() {
  const [reels, yt] = await Promise.allSettled([loadReels(), loadYt()]);
  const y = yt.status === "fulfilled" && !mustPurge(yt.value, new Date()) ? yt.value : emptyYtStore();
  return { reels: reels.status === "fulfilled" ? reels.value.reels : {}, yt: y, error: [reels.status === "rejected" ? "FB／IG" : "", yt.status === "rejected" ? "YouTube" : ""].filter(Boolean).join("、") };
}

async function home() {
  const index = (await loadIndex()) ?? (await locked(async (x) => x));
  const [f, p] = await Promise.all([loadPersonas(), platforms()]);
  return {
    rows: index.rows, settings: index.settings, log: index.log.slice(0, 50), imports: index.imports, advice: index.advice, costs: index.costs.slice(0, 50),
    personas: { version: f.version, source: f.source, total: f.personas.length, counts: segmentCounts(f.personas), strict: segmentCounts(f.personas.filter(isStrict)), diff: quotaDiff(f.personas) },
    videos: videosOf(Object.values(p.reels), p.yt), platformError: p.error, dir: DIR,
  };
}

async function tracked() {
  let index = (await loadIndex()) ?? (await locked(async (x) => x));
  const p = await platforms();
  // YouTube 已解除連接或授權過期刪除：依既有保存規則，一併移除對 YouTube 影片的關聯
  if (!p.error && !p.yt.channel && index.rows.some((r) => r.track?.links.YT)) index = await locked(async (x) => {
    for (const r of x.rows.filter((r) => r.track?.links.YT)) { const q = await loadProject(r.id); if (q?.track) { delete q.track.links.YT; await saveProject(q, x, `YouTube 已解除連接，移除「${q.name}」的 YouTube 關聯`); } }
    return x;
  });
  const now = new Date();
  const works = buildTracked(index.rows, p.reels, p.yt, now);
  // 每滿 10 支有效作品自動產生一次建議（只存文字，不改權重）
  const combos = [...new Set(works.map((w) => w.series))].flatMap((s) => (["FB", "IG"] as const).flatMap((pf) => MODELS.filter((m) => m.domain === "video").map((m) => adviceFor(works, pf, s, m.id, now.toISOString()))));
  if (!p.error && combos.some((a) => a && !index.advice.some((x) => x.key === a.key))) index = await locked(async (x) => {
    const fresh = combos.filter((a) => a !== null && !x.advice.some((y) => y.key === a.key)) as typeof x.advice;
    if (fresh.length) { x.advice.push(...fresh); await saveIndex(x, `自動產生 ${fresh.length} 則模型改善建議（權重未變動）`); }
    return x;
  });
  return { works, advice: index.advice, platformError: p.error };
}

const tw = (iso: string) => new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
const xlsxReply = (b: Buffer, name: string) => new Response(new Uint8Array(b), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "private, no-store" } });

async function exportList(rows: IndexRow[]) {
  const t = (await tracked()).works;
  return writeXlsx([
    { name: "市調紀錄", rows: [["日期", "名稱", "類型", "系列", "集數", "版本", "方法（非真人調查）", "模型", "模擬分數", "社群貼文分數（另外評分）", "決策建議", "實際驗證"], ...rows.map((r) => [tw(r.createdAt), r.name, MODE_LABEL[r.mode], r.series, r.episode, `V${r.versions}`, METHOD_LABEL[r.method], r.model, r.score, r.post ?? "", LEVELS[r.level].text, r.track ? "追蹤中" : r.seed ? "尚待實際驗證" : "未追蹤"])] },
    { name: "真實平台數據", rows: [["作品", "預測時間", "預測先於發布", "平台", "影片ID", "時點", "狀態", ...ACTUALS], ...t.filter((x) => rows.some((r) => r.id === x.id)).flatMap((x) => x.videos.flatMap((v) => (Object.keys(WINDOWS) as Win[]).map((w) => [x.name, tw(x.predictedAt), v.early ? "是" : "否", PLATFORM_NAME[v.platform], v.key, WIN_LABEL[w], v.windows[w].note, ...ACTUALS.map((k) => { const c = v.windows[w].cells[k]; return typeof c === "number" ? c : cellText(c); })])))] },
  ]);
}
function exportOne(p: Project) {
  const v = p.versions.flatMap((ver) => ver.results.map((r) => ({ ver, r })));
  // 一列一份評分：劇本（或商品、文案）一列，社群貼文另外一列，不合併
  const rows = v.flatMap(({ ver, r }) => r.variants.flatMap((x): { ver: Version; r: Result; x: VariantResult; part: string; post: boolean }[] => [
    { ver, r, x, part: r.part === "post" ? "社群貼文" : kindOf(ver.input), post: r.part === "post" },
    ...(x.post ? [{ ver, r, x: x.post, part: "社群貼文", post: true }] : []),
  ]));
  return writeXlsx([
    { name: "摘要", rows: [["版本", "時間", "內容（分開評分）", "方法（非真人調查）", "抽樣方式", "實際人數", "原庫人數", "擴充人數（合成）", "目標人數", "原庫符合", "人數說明", "毒舌審查人數", "毒舌審查分數（獨立）", "受眾", "素材版本", "模型", "分數", "決策建議", "最大優勢", "最大問題", "優先改善"], ...rows.map(({ ver, r, x, part, post }) => [`V${ver.no}`, tw(r.at), part, METHOD_LABEL[r.method], r.sample ? SAMPLING_LABEL[r.sample.mode] : "未知（舊紀錄）", r.n, r.sample?.base ?? "未知", r.sample?.extra ?? "未知", r.want, r.eligible, shortReason(r, ver.input.mode === "roast"), ver.input.mode === "roast" ? "" : x.strict?.n ?? "", ver.input.mode === "roast" ? "" : x.strict?.score ?? "", r.segments.join("、"), x.label, post ? postModel(x) : r.model, post ? postScore(x) : x.scores[r.model], post ? "" : LEVELS[r.level].text, x.best, x.worst, x.topFix])] },
    { name: "各項評分", rows: [["版本", "方法", "內容（分開評分）", "素材版本", "項目", "分數", "資料涵蓋率%"], ...rows.flatMap(({ ver, r, x, part }) => [...Object.entries(x.scores).map(([k, s]) => [`V${ver.no}`, METHOD_LABEL[r.method], part, x.label, `總分 ${k}`, s ?? "未評估", x.coverage]), ...x.dims.map((d) => [`V${ver.no}`, METHOD_LABEL[r.method], part, x.label, d.label, d.score ?? "未評估"]), ...(filmComplete(x.film) ? Object.entries(x.film!).map(([k, s]) => [`V${ver.no}`, METHOD_LABEL[r.method], "成片", x.label, `成片（ChatGPT 回報，請核對版本）｜${FILM_DIMS.find((d) => d.key === k)?.label ?? k}`, s ?? "未評估"]) : [])])] },
    { name: "AI自我審查", rows: [["版本", "內容（分開評分）", "素材版本", "內容類型", "評估來源", "規則版本", "項目", "評估項目", "初步判斷", "支持證據", "反方證據", "適用", "裁決理由", "最終裁決", "原始扣分", "最終扣分", "是否需要修改"], ...rows.flatMap(({ ver, x, part }) => (x.audit ? x.audit.map((a) => [`V${ver.no}`, part, x.label, x.type ? TYPE_LABEL[x.type] : "", a.source, a.rules, a.dim, a.item, a.claim, a.evidence.join("、"), a.counter.join("、"), a.applicable ? "是" : "否", a.reason, `${VERDICTS[a.verdict].text}（${a.verdict}）`, a.raw, a.final, a.needFix ? "是" : "否"]) : [[`V${ver.no}`, part, x.label, "", "舊規則", "未經審查", "", "舊紀錄沒有審查資料，原樣保留", "", "", "", "", "", "", "", "", ""]]))] },
    { name: "修改前後反向驗證", rows: [["新版", "原版", "內容", "模型", "原版分數（同條件重算）", "新版分數", "結論", "檢查", "結果", "說明"], ...v.flatMap(({ ver, r }) => (r.retest ? [...r.retest.checks.map((c) => [`V${ver.no}`, `V${r.retest!.base}`, r.retest!.part ? "社群貼文" : kindOf(ver.input), r.retest!.model, r.retest!.before, r.retest!.after, r.retest!.verdict, c.q, c.ok === null ? "無法判斷" : c.ok ? "通過" : "注意", c.note]), ...r.retest.wrong.map((w) => [`V${ver.no}`, `V${r.retest!.base}`, "", "", "", "", "", "檢討先前建議", "注意", w])] : []))] },
    { name: "拒絕原因與毒舌", rows: [["版本", "內容（分開評分）", "素材版本", "類型", "內容", "比例或改法"], ...rows.flatMap(({ ver, x, part }) => [...x.rejects.map((y) => [`V${ver.no}`, part, x.label, "拒絕原因（模擬）", y.reason, `${y.pct}%`]), ...x.roast.map((y) => [`V${ver.no}`, part, x.label, y.q, y.a, y.fix])])] },
    { name: "原始輸入", rows: [["版本", "素材版本", "文字", "社群貼文（另外評分）", "售價", "檔案"], ...p.versions.flatMap((ver) => ver.input.variants.map((x) => [`V${ver.no}`, x.label, x.text, x.post ?? "", x.price, x.files.map((f) => f.name).join("、")]))] },
    { name: "方法與限制", rows: [["說明"], ...[...new Set(v.flatMap((x) => x.r.limits))].map((x) => [x])] },
  ]);
}

export async function GET(request: Request) {
  const no = marketGuard(request);
  if (no) return no;
  const q = new URL(request.url).searchParams;
  try {
    const id = q.get("id");
    if (q.get("view") === "verify") return NextResponse.json(await tracked());
    if (q.get("view") === "audience") {
      // 表單預覽用：和實際分析同一套比對與擴充邏輯，只回人數
      const f = await loadPersonas(), names = (q.get("segments") ?? "").split(",").filter(Boolean), match = q.get("match") === "all" ? "all" : "any";
      const pool = inSegments(f.personas, names, match), ex = q.get("mode") === "precise" ? expandPersonas(f.personas, names, match) : null;
      return NextResponse.json({ total: f.personas.length, eligible: pool.length, strict: pool.filter(isStrict).length, precise: ex && { keep: ex.base, add: ex.extra, missing: ex.missing, reason: ex.reason } });
    }
    if (q.get("view") === "personas") {
      const f = await loadPersonas();
      if (q.get("export")) return xlsxReply(writeXlsx([{ name: "虛擬消費者（合成資料）", rows: [FIELDS.map((x) => x[1]), ...f.personas.map((p) => FIELDS.map(([k]) => { const v = p[k]; return Array.isArray(v) ? v.join("、") : typeof v === "boolean" ? (v ? "有" : "無") : v; }))] }]), "虛擬消費者.xlsx");
      const s = (q.get("q") ?? "").trim(), hit = f.personas.filter((p) => !s || JSON.stringify(Object.values(p)).includes(s));
      return NextResponse.json({ total: hit.length, personas: hit.slice(0, 50) });
    }
    if (id) {
      const p = await loadProject(id);
      if (!p) return bad("找不到這筆市調", 404);
      return q.get("export") ? xlsxReply(exportOne(p), `${p.name}.xlsx`) : NextResponse.json({ project: p });
    }
    if (q.get("export")) {
      const ids = new Set((q.get("ids") ?? "").split(",").filter(Boolean)), index = await loadIndex();
      return xlsxReply(await exportList((index?.rows ?? []).filter((r) => !ids.size || ids.has(r.id))), "AI市調歷史紀錄.xlsx");
    }
    return NextResponse.json(await home());
  } catch (e) {
    return fail(e);
  }
}

/** 執行市調並逐步回報「真正完成」的階段（一行一個 JSON） */
function analyze(body: Record<string, unknown>) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    async start(ctl) {
      const send = (x: object) => ctl.enqueue(enc.encode(JSON.stringify(x) + "\n"));
      try {
        let input;
        try { input = cleanInput(body.input, (p) => isMarketFile(p) && (p as string).startsWith(`${DIR}/files/`)); } catch (e) { throw new Bad((e as Error).message); }
        const requestId = body.requestId;
        if (!isId(requestId)) throw new Bad("要求編號不正確");
        const f = await loadPersonas();
        const print = sha(fingerprintText(input, f.version));
        await locked(async (index) => {
          const parentId = isId(body.parentId) ? body.parentId : null;
          const project = await loadProject(parentId ?? requestId);
          if (parentId && !project) throw new Bad("找不到原本的市調");
          // 重複送出、或內容條件完全相同 → 直接用既有結果
          const again = project?.versions.find((v) => v.fingerprint === print || v.results[0].id === requestId);
          if (project && again) return send({ done: true, id: project.id, reused: true, version: again.no });
          // 改稿來源：只接受這筆市調裡真的存在的版本與素材版本；說明文字由伺服器組，不收自由文字
          const from = body.from && typeof body.from === "object" ? (body.from as Record<string, unknown>) : null;
          const src = from && project?.versions.find((v) => v.no === from.version), how = from && REWRITE_HOW.find((h) => h === from.how), label = typeof from?.label === "string" ? from.label : "";
          if (from && (!src || !how || (label !== "" && !src.input.variants.some((v) => v.label === label)))) throw new Bad("改稿來源不正確，請重新整理頁面再試");
          const same = !parentId && index.rows.find((r) => r.fingerprint === print && !r.archived);
          if (same) return send({ done: true, id: same.id, reused: true });
          if (project && !parentId) throw new Bad("要求編號重複，請重新整理頁面");
          send({ stage: STAGES[0] });
          const now = new Date().toISOString();
          const opt = { personas: f.personas, personaVersion: f.version, thresholds: index.settings.thresholds, now, id: requestId };
          const r = await runRule(input, { ...opt, stage: (s) => send({ stage: s }) }).catch((e) => { throw e instanceof EmptySample ? new Bad(e.message) : e; });
          const field = REWRITE_FIELD.find((x) => x === from?.field) ?? "";
          if (src && how) r.limits.push(sourceLine(src.no, how, label, field));
          // 修改後重新測試：用同樣的人、同一套規則把原版重算一次再比，結論存在新版裡，原版不動
          const base = src ?? project?.versions[project.versions.length - 1];
          if (base) { const k = Math.max(0, input.variants.findIndex((x) => x.label === label)); const got = await retest(base, input, r, opt, k); if (got) r.retest = got; }
          const v: Version = { no: (project?.versions.length ?? 0) + 1, at: now, input, results: [r], fingerprint: print };
          const p: Project = project ? { ...project, versions: [...project.versions, v] } : { id: requestId, name: input.name, createdAt: now, updatedAt: now, archived: false, versions: [v], track: null };
          index.costs = [{ at: now, what: `${METHOD_LABEL.rule}：${p.name} V${v.no}`, usd: 0 }, ...index.costs].slice(0, 500);
          await saveProject(p, index, `市調「${p.name}」V${v.no}（規則模擬，${r.n} 人，費用 0）`);
          send({ stage: STAGES[4] });
          send({ done: true, id: p.id, version: v.no });
        });
      } catch (e) {
        if (!(e instanceof Bad) && !(e instanceof Busy)) console.error("Market analyze failed", e);
        send({ error: e instanceof Bad || e instanceof Busy ? e.message : "分析失敗，你的輸入與檔案都還在，請再按一次" });
      }
      ctl.close();
    },
  }), { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" } });
}

async function importExcel(body: Record<string, unknown>) {
  if (!isMarketFile(body.path) || !body.path.endsWith(".xlsx") || !body.path.startsWith(`${DIR}/files/`)) throw new Bad("請先上傳 Excel（xlsx）");
  const stream = await openPrivate(body.path);
  if (!stream) throw new Bad("找不到上傳的檔案");
  const buf = Buffer.from(await new Response(stream).arrayBuffer());
  let sheets;
  try { sheets = readXlsx(buf); } catch (e) { throw new Bad((e as Error).message); }
  const found = sheets.map((s) => ({ s, p: parsePersonas(s.rows) })).filter((x) => x.p).sort((a, b) => b.p!.personas.length - a.p!.personas.length)[0];
  const pilots = [...new Map(sheets.filter((s) => s !== found?.s).flatMap((s) => findPilot(s.rows)).map((x) => [x.ep, x])).values()];
  const hash = sha(buf), name = String(body.name ?? "匯入.xlsx").slice(0, 120);
  const people = found?.p?.personas ?? [];
  const preview = { sheets: sheets.map((s) => `${s.name}（${s.rows.length} 列）`), personas: people.length, personaSheet: found?.s.name ?? "", errors: found?.p?.errors.slice(0, 20) ?? [], errorCount: found?.p?.errors.length ?? 0, missing: found?.p?.missing ?? [], ignored: found?.p?.ignored ?? [], quota: people.length ? quotaDiff(people) : [], pilots, diffs: pilotDiff(pilots) };
  if (!people.length && !pilots.length) throw new Bad(`看不出人物或盲測分數。工作表：${preview.sheets.join("、")}。人物表需要「年齡」「消費人格」欄；盲測表需要 B01 這類編號與「分數」欄。`);
  if (body.confirm !== true) return { preview, duplicate: ((await loadIndex())?.imports ?? []).some((x) => x.sha === hash) };
  return locked(async (index: MarketIndex) => {
    if (index.imports.some((x) => x.sha === hash)) throw new Bad("這個 Excel 已經匯入過，沒有重複匯入");
    if (people.length && people.length < 100) throw new Bad(`只有 ${people.length} 位有效人物，至少需要 100 位才能取代人物資料庫`);
    if (people.length) await savePersonas({ version: `匯入-${hash.slice(0, 8)}`, source: name, at: new Date().toISOString(), personas: people });
    const n = await addPilots(index, pilots, `Excel：${name}`);
    index.imports.unshift({ at: new Date().toISOString(), sha: hash, name, personas: people.length, pilots: n, diffs: preview.diffs });
    await saveIndex(index, `匯入 Excel「${name}」：人物 ${people.length}、盲測 ${n}`);
    return { ok: true, preview };
  });
}

export async function POST(request: Request) {
  const no = marketGuard(request);
  if (no) return no;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("格式錯誤");
  if (body.action === "analyze") return analyze(body);
  try {
    if (body.action === "import") return NextResponse.json(await importExcel(body));
    if (body.action === "settings") return NextResponse.json(await locked(async (index) => {
      const t = (Array.isArray(body.thresholds) ? body.thresholds : []).map(Number);
      if (t.length !== 3 || t.some((x: number) => !(x > 0 && x <= 100)) || !(t[0] > t[1] && t[1] > t[2])) throw new Bad("門檻要由高到低，介於 1～100");
      const cap = (v: unknown) => { const n = Number(v ?? 0); if (!(n >= 0 && n <= 1000)) throw new Bad("成本上限介於 0～1000 美元"); return n; };
      // 付費呼叫沒有串接，一律維持關閉
      index.settings = { thresholds: t as [number, number, number], paid: false, daily: cap(body.daily), monthly: cap(body.monthly) };
      await saveIndex(index, `更新設定：門檻 ${t.join("／")}（只影響之後的新市調）`);
      return { settings: index.settings };
    }));

    const id = body.id;
    const p0 = isId(id) ? await loadProject(id) : null;
    if (!p0) return bad("找不到這筆市調", 404);
    if (body.action === "prompt") {
      const v = p0.versions.find((x) => x.no === body.version);
      if (!v) return bad("找不到這個版本");
      const all = (await loadPersonas()).personas, strict = v.input.mode === "roast", part = body.part === "post" ? "post" : "script";
      if (part === "post" && !v.input.variants.some((x) => x.post)) return bad("這個版本沒有社群貼文");
      const ps = v.input.sampling === "precise" && !strict ? expandPersonas(all, v.input.segments, v.input.match ?? "any").people : sample(inSegments(all, v.input.segments, v.input.match ?? "any").filter((x) => !strict || isStrict(x)), strict ? ROAST_SIZE : PLAN_SIZE[v.input.plan]);
      // 核對碼綁定作品與版本：別的作品、別的版本、另一欄的結果都貼不進來
      return NextResponse.json({ prompt: buildPrompt(v.input, ps, part, `${p0.id}:${v.no}`) });
    }
    return NextResponse.json(await locked(async (index) => {
      const p = (await loadProject(id))!;
      if (body.action === "rename") {
        const name = String(body.name ?? "").trim().slice(0, 80);
        if (!name) throw new Bad("請輸入名稱");
        p.name = name;
        await saveProject(p, index, `改名為「${name}」`);
      } else if (body.action === "archive") {
        p.archived = body.archived === true;
        await saveProject(p, index, `${p.archived ? "封存" : "還原"}「${p.name}」`);
      } else if (body.action === "paste") {
        const v = p.versions.find((x) => x.no === body.version);
        if (!v || v.results[0].method === "history") throw new Bad("這個版本不能貼回分析結果");
        const f = await loadPersonas();
        const part = body.part === "post" ? "post" : "script";
        const text = String(body.text ?? ""), rid = `ai-${part === "post" ? "p" : ""}${sha(text.trim()).slice(0, 23)}`;
        if (v.results.some((r) => r.id === rid)) throw new Bad("這份結果已經貼過了");
        let r;
        try { r = parsePaste(text, v.input, v.results.find((x) => x.method === "rule") ?? null, { personaVersion: f.version, thresholds: index.settings.thresholds, now: new Date().toISOString(), id: rid }, part, `${p.id}:${v.no}`); } catch (e) { throw new Bad((e as Error).message); }
        v.results.push(r);
        await saveProject(p, index, `貼回 ChatGPT ${part === "post" ? "社群貼文" : ""}結果：「${p.name}」V${v.no}`);
      } else if (body.action === "track") {
        // 使用者指定實際發布的版本；預測鎖定後不再變動
        const chosen = p.versions.find((x) => x.no === body.version);
        let v = chosen ?? p.versions[p.versions.length - 1], r = mainResult(v);
        if (domainOf(v.input) === "product") throw new Bad("只有影片與文案類市調可以加入成效追蹤");
        const pf0 = await platforms();
        const known = new Map(videosOf(Object.values(pf0.reels), pf0.yt).map((x) => [x.key, x.at]));
        const links: NonNullable<Project["track"]>["links"] = {};
        for (const pf of ["FB", "IG", "YT"] as const) {
          const k = body.links?.[pf];
          if (!k) continue;
          if (typeof k !== "string" || !k.startsWith(`${pf}:`) || (!known.has(k) && p.track?.links[pf] !== k)) throw new Bad(`${PLATFORM_NAME[pf]} 影片不正確`);
          const other = index.rows.find((x) => x.id !== p.id && !x.archived && x.track?.links[pf] === k);
          if (other) throw new Bad(`這支 ${PLATFORM_NAME[pf]} 影片已經關聯到「${other.name}」`);
          links[pf] = k;
        }
        // 紀錄裡沒有「A/B 哪一版」的欄位，多版本不能綁定成效
        if (!p.track && domainOf(v.input) === "video" && v.input.variants.length > 1 && Object.keys(links).length) throw new Bad("這筆有多個版本，系統無法記錄發布的是哪一版。請在結果頁把實際發布的那一版「另存成單一市調」再關聯");
        // 影片已發布：改用發布前最後一次的結果；沒有的話仍保存，但驗證時會標示「不能算預測」
        const cut = Object.values(links).map((k) => known.get(k!) ?? "9999").sort()[0] ?? "9999";
        const early = p.versions.flatMap((x) => x.results.map((y) => ({ x, y }))).filter(({ x, y }) => y.at < cut && (chosen ? x.no === chosen.no : domainOf(x.input) === domainOf(v.input))).at(-1);
        if (early && r.at >= cut) { v = early.x; r = early.y; }
        // 預測只在第一次加入追蹤時存下，之後改配對、重測或貼回結果都不會變
        p.track = p.track ? { ...p.track, links } : { at: new Date().toISOString(), links, prediction: { ...(postOf(v) ? { post: postOf(v)!.x.scores } : {}), at: r.at, version: v.no, resultId: r.id, method: r.method, scores: r.variants[r.pick].scores, dims: Object.fromEntries(dimsOf(modelById(r.model)!).map((d) => [d.key, r.variants[r.pick].dims.find((x) => x.key === d.key)?.score ?? null])) } };
        await saveProject(p, index, `成效追蹤：「${p.name}」關聯 ${Object.values(links).join("、") || "（等待發布）"}`);
      } else throw new Bad("不支援的操作");
      return { project: p };
    }));
  } catch (e) {
    return fail(e);
  }
}
