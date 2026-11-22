// Copies the backend tester (tools/backend-tester) into public/backend-tester/ so Vercel serves it at /backend-tester/.
// Run after changing the tester and commit the result (Vercel builds from this folder only).
//   node scripts/sync-tester.mjs
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "../../tools/backend-tester");
const out = path.resolve(here, "../public/backend-tester");
mkdirSync(out, { recursive: true });
for (const f of ["index.html", "signing.js"]) copyFileSync(path.join(src, f), path.join(out, f));
console.log(`backend tester copied to ${out}`);
