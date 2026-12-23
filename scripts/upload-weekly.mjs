// 上傳最新的週報 CSV 到官網後台。金鑰放環境變數 SOCIAL_UPLOAD_TOKEN，或使用者資料夾的 .cutepoint-upload-token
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
    fs.appendFileSync(path.join(dir, "上傳紀錄.log"), line + "\n");
  } catch {}
};

try {
  const tokenFile = path.join(os.homedir(), ".cutepoint-upload-token");
  const token = (process.env.SOCIAL_UPLOAD_TOKEN || (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, "utf-8") : "")).trim();
  if (!token) throw new Error("找不到上傳金鑰");

  // 取檔名結束日期最新的一份
  const files = fs.readdirSync(dir).filter((f) => /^FB_IG_觸及率_\d{8}-\d{8}\.csv$/.test(f));
  const name = files.sort((a, b) => a.slice(-12).localeCompare(b.slice(-12))).at(-1);
  if (!name) throw new Error("週報資料夾沒有觸及率 CSV");

  const res = await fetch(`${site}/api/admin/social/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-upload-token": token },
    body: JSON.stringify({ name, text: fs.readFileSync(path.join(dir, name), "utf-8") }),
    signal: AbortSignal.timeout(60_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${json.error ?? ""}`);
  const age = (Date.now() - Date.parse(`${json.dataDate}T00:00:00+08:00`)) / 86400000;
  log(`成功 ${name}｜新增 ${json.added}／重複 ${json.duplicate}｜資料日期 ${json.dataDate}${age >= 8 ? "｜注意：CSV 超過一週未更新" : ""}`);
} catch (e) {
  log(`失敗｜${e.message}`);
  process.exitCode = 1;
}
