import assert from "node:assert/strict";
import { cleanFiles, isAllowedFile, isUploadPath } from "../src/lib/uploads.ts";

assert.ok(isAllowedFile("照片.WEBP"));
assert.ok(!isAllowedFile("a.html") && !isAllowedFile("a.svg"));
assert.ok(!isUploadPath("inquiries.json") && !isUploadPath("inquiries/../a.png"));
assert.deepEqual(cleanFiles([{ name: "a", pathname: "cases/a.png" }, null]), []);
assert.equal(cleanFiles([{ name: "a.png", pathname: "inquiries/1-a.png" }]).length, 1);
console.log("check-uploads PASS");
