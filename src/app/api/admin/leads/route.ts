import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
import { isTestInquiry } from "@/lib/analytics";
import { LEAD_CATEGORIES, STATUSES, type Lead, type LeadCategory, type LeadStatus, type LeadStore } from "@/lib/leads";
import { loadLeads, saveLeads } from "@/lib/leadStore";
import { CATEGORIES } from "@/lib/socialAnalytics";
import { readInquiries } from "@/app/api/inquiries/route";

export const dynamic = "force-dynamic";

// 留言是個資：正式站沒設管理密碼就完全不提供
function denied(request: Request) {
  if (process.env.VERCEL && !process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD 未設定" }, { status: 503 });
  return isAuthed(request) ? null : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

// 只回傳統計需要的欄位，不帶詢價人聯絡資料。讀取失敗回 null（畫面顯示「未取得」而不是 0）
async function inquiryList() {
  try {
    return (await readInquiries()).filter((i) => !isTestInquiry(i.clientName)).map((i) => ({ id: i.id, createdAt: i.createdAt, productType: i.productType ?? "", status: i.status ?? "" }));
  } catch {
    return null;
  }
}
const reply = async (store: LeadStore) => NextResponse.json({ store: { ...store, removed: [] }, inquiries: await inquiryList() });

export async function GET(request: Request) {
  const no = denied(request);
  if (no) return no;
  try {
    return await reply(await loadLeads());
  } catch {
    return NextResponse.json({ error: "讀取社群商機失敗" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const no = denied(request);
  if (no) return no;
  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("格式錯誤");
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  try {
    const store = await loadLeads();
    if (body.action === "manual") {
      const text = str(body.text, 1000);
      const at = new Date(str(body.date, 40) || Date.now());
      if (!text || Number.isNaN(at.getTime())) return bad("請輸入詢問內容與正確日期");
      const id = `其他:${crypto.randomUUID()}`;
      const series = (CATEGORIES as readonly string[]).includes(body.series) ? (body.series as string) : "未分類";
      store.comments[id] = { id, leadId: id, platform: "其他", postId: "", postName: series, url: "", text, at: at.toISOString(), author: "", replied: null };
      store.leads[id] = { status: "待回覆", setAt: new Date().toISOString() };
      await saveLeads(store);
      return await reply(store);
    }
    const id = str(body.id, 200);
    const mine = Object.values(store.comments).filter((c) => c.leadId === id);
    if (!mine.length) return bad("找不到這筆商機");
    if (body.action === "delete") {
      for (const c of mine) {
        delete store.comments[c.id];
        store.removed.push(c.id);
      }
      delete store.leads[id];
      for (const l of Object.values(store.leads)) if (l.linkedTo === id) delete l.linkedTo;
      await saveLeads(store, true);
      return await reply(store);
    }
    if (body.action !== "update") return bad("不支援的動作");
    const next: Lead = { ...store.leads[id] };
    if (body.status !== undefined) {
      if (!(STATUSES as readonly string[]).includes(body.status)) return bad("狀態不正確");
      next.status = body.status as LeadStatus;
      next.setAt = new Date().toISOString();
    }
    if (body.category !== undefined) {
      if (!(LEAD_CATEGORIES as readonly string[]).includes(body.category)) return bad("分類不正確");
      next.category = body.category as LeadCategory;
    }
    if (body.note !== undefined) next.note = str(body.note, 500);
    if (body.linkedTo !== undefined) {
      const to = str(body.linkedTo, 200);
      const ok = !to || /^inq:CP-\d+$/.test(to) || (to !== id && Object.values(store.comments).some((c) => c.leadId === to));
      if (!ok) return bad("找不到要關聯的紀錄");
      next.linkedTo = to || undefined;
    }
    store.leads[id] = next;
    await saveLeads(store);
    return await reply(store);
  } catch {
    return NextResponse.json({ error: "儲存失敗" }, { status: 500 });
  }
}
