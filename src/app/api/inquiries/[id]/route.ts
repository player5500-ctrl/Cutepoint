import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/adminAuth";
// 與父路由共用同一套 Blob 雙軌儲存（避免兩處邏輯不一致）
import { readInquiries, saveInquiries } from "../route";
import { isUploadPath } from "@/lib/uploads";

// DELETE: 刪除詢價單與其附件（附件含個資，一併移除）
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isAuthed(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const { id } = await params;
    const inquiries = await readInquiries();
    const target = inquiries.find((inq) => inq.id === id);
    if (!target) {
      return NextResponse.json({ error: "Inquiry not found" }, { status: 404 });
    }
    const rest = inquiries.filter((inq) => inq !== target);
    if (!(await saveInquiries(rest))) throw new Error("save failed");

    // 紀錄已刪除；附件刪除失敗只回報，不讓整個操作失敗
    let filesFailed = false;
    const paths = (target.files || []).map((f) => f.pathname).filter(isUploadPath);
    const token = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
    if (paths.length && token) {
      try {
        const { del } = await import("@vercel/blob");
        await del(paths, { token });
      } catch (e) {
        console.error("Failed to delete inquiry files", e);
        filesFailed = true;
      }
    }
    return NextResponse.json({ success: true, filesFailed });
  } catch (error) {
    console.error("Error deleting inquiry", error);
    return NextResponse.json({ error: "Failed to delete inquiry" }, { status: 500 });
  }
}

// PUT: Update single inquiry fields
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isAuthed(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const { id } = await params;
    const body = await request.json();
    
    const inquiries = await readInquiries();
    const index = inquiries.findIndex((inq) => inq.id === id);

    if (index === -1) {
      return NextResponse.json({ error: "Inquiry not found" }, { status: 404 });
    }

    // Update fields
    const current = inquiries[index];
    inquiries[index] = {
      ...current,
      status: body.status !== undefined ? body.status : current.status,
      assignee: body.assignee !== undefined ? body.assignee : current.assignee,
      officialQuote: body.officialQuote !== undefined ? Number(body.officialQuote) : current.officialQuote,
      internalNotes: body.internalNotes !== undefined ? body.internalNotes : current.internalNotes,
    };

    await saveInquiries(inquiries);

    return NextResponse.json({ success: true, data: inquiries[index] });
  } catch (error) {
    console.error("Error updating inquiry", error);
    return NextResponse.json({ error: "Failed to update inquiry" }, { status: 500 });
  }
}
