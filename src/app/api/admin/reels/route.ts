import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { metaReady } from "@/lib/metaReels";
import { privateStoreReady } from "@/lib/privateStore";
import { applyCapture, abnormal, correct, dueWindows, emptyMetrics, METRICS, WINDOWS, type Metrics, type Tags, type Win } from "@/lib/reels";
import { loadReels, saveReels } from "@/lib/reelStore";

export const dynamic = "force-dynamic";

function guard(request: Request) {
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD 未設定" }, { status: 503 });
  if (!privateStoreReady()) return NextResponse.json({ error: "尚未設定私有儲存空間" }, { status: 503 });
  return null;
}

export async function GET(request: Request) {
  const bad = guard(request);
  if (bad) return bad;
  try {
    return NextResponse.json({ store: await loadReels(), metaReady: metaReady() });
  } catch (e) {
    console.error("Failed to read reels", e);
    return NextResponse.json({ error: "讀取失敗" }, { status: 500 });
  }
}

// 空白 → null（不是 0）
function parseMetrics(input: Record<string, unknown>): Metrics {
  const out = emptyMetrics();
  for (const [k, label] of METRICS) {
    const v = input?.[k];
    if (v === "" || v === null || v === undefined) continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${label} 必須是 0 以上的數字`);
    out[k] = n;
  }
  return out;
}

const text = (v: unknown) => String(v ?? "").trim().slice(0, 40);

export async function POST(request: Request) {
  const bad = guard(request);
  if (bad) return bad;
  try {
    const body = await request.json();
    const store = await loadReels();
    const r = store.reels[String(body.id)];
    if (!r) return NextResponse.json({ error: "找不到影片" }, { status: 404 });
    const now = new Date();
    try {
      if (body.action === "tags") {
        const t = body.tags ?? {};
        const outro = t.outroSec === "" || t.outroSec === null || t.outroSec === undefined ? null : Number(t.outroSec);
        r.tags = {
          category: text(t.category),
          plot: text(t.plot),
          tool: (["Flow", "Muse", "其他"].includes(t.tool) ? t.tool : "") as Tags["tool"],
          opening: text(t.opening),
          outroSec: outro !== null && Number.isFinite(outro) && outro >= 0 ? outro : null,
          traffic: t.traffic === "organic" || t.traffic === "paid" ? t.traffic : "unknown",
          episode: text(t.episode).toUpperCase(),
          character: text(t.character),
          firstLaughSec: t.firstLaughSec === "" || t.firstLaughSec == null || !(Number(t.firstLaughSec) >= 0) ? null : Number(t.firstLaughSec),
          productionTime: text(t.productionTime),
        };
        const len = Number(body.lengthSec);
        if (body.lengthSec !== "" && body.lengthSec !== undefined && len > 0) r.lengthSec = len;
      } else if (body.action === "ignore") {
        r.ignored = body.ignored === true;
        if (r.ignored) r.errors = {};
      } else if (body.action === "manual") {
        const metrics = parseMetrics(body.metrics);
        if (metrics.views === null) throw new Error("請至少填播放量");
        if (abnormal(metrics)) throw new Error("播放量 0 卻有觀看時間，請確認數字");
        if (!dueWindows(r, now).length) throw new Error("現在不在可擷取時間內（滿時點後 36 小時內，且尚無快照）");
        applyCapture(r, metrics, now, "manual");
      } else if (body.action === "correct" && Object.hasOwn(WINDOWS, body.window)) {
        correct(r, body.window as Win, parseMetrics(body.metrics), String(body.note ?? ""), now);
      } else throw new Error("不支援的操作");
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
    await saveReels(store);
    return NextResponse.json({ store });
  } catch (e) {
    console.error("Failed to save reels", e);
    return NextResponse.json({ error: "儲存失敗" }, { status: 500 });
  }
}
