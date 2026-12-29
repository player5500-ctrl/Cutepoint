// 由 Windows 工作排程器每小時呼叫：有到期的 24H／72H／7天 快照才抓，沒有就直接結束。金鑰同 upload-weekly.mjs。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.env.WEEKLY_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../週報");
const site = process.env.SITE_URL || "https://cutepoint.vercel.app";
const log = (msg) => {
  const line = `${new Date().toLocaleString("zh-TW", { hour12: false, timeZone: "Asia/Taipei" })}｜${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(path.join(dir, "同步紀錄.log"), line + "\n");
  } catch {}
};

try {
  const tokenFile = path.join(os.homedir(), ".cutepoint-upload-token");
  const token = (process.env.SOCIAL_UPLOAD_TOKEN || (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, "utf-8") : "")).trim();
  if (!token) throw new Error("找不到金鑰");
  const post = async (url) => {
    const res = await fetch(`${site}${url}`, { method: "POST", headers: { "x-upload-token": token }, signal: AbortSignal.timeout(90_000) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`HTTP ${res.status} ${json.error ?? ""}`);
    return json;
  };
  // 影片快照優先；留言排在後面，快照失敗也仍會嘗試
  let skipped = false;
  try {
    const json = await post("/api/admin/reels/sync");
    skipped = json.skipped === true;
    if (skipped) console.log("沒有到期的快照");
    else log(`檢查 ${json.checked}｜新快照 ${json.snapshots}｜失敗 ${json.failed}${json.errors?.length ? `｜${json.errors.join("；")}` : ""}`);
    if (json.failed || json.errors?.length) process.exitCode = 1;
  } catch (e) {
    log(`快照失敗｜${e.message}`);
    process.exitCode = 1;
  }
  try {
    const leads = skipped ? null : await post("/api/admin/leads/sync");
    if (leads) log(`新留言 ${leads.added}${leads.errors?.length ? `｜${leads.errors.join("；")}` : ""}`);
  } catch (e) {
    log(`留言失敗｜${e.message}`);
    process.exitCode = 1;
  }
  // YouTube 獨立執行：尚未連接或沒有到期時伺服器會直接略過
  try {
    const yt = await post("/api/admin/youtube/sync");
    if (!yt.skipped) log(`YouTube 影片 ${yt.videos}｜新快照 ${yt.snapshots}${yt.errors?.length ? `｜${yt.errors.join("；")}` : ""}`);
    if (yt.errors?.length) process.exitCode = 1;
  } catch (e) {
    log(`YouTube 失敗｜${e.message}`);
    process.exitCode = 1;
  }
} catch (e) {
  log(`失敗｜${e.message}`);
  process.exitCode = 1;
}
