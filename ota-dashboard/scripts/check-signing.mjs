// Runs the request signer (lib/machine.ts) against the two test vectors from the integration guide.
//   node scripts/check-signing.mjs        (Node 22.18+ runs the TypeScript file directly)
import { selfTest } from "../lib/machine.ts";

const results = await selfTest();
for (const r of results) console.log(`${r.ok ? "OK  " : "FAIL"} ${r.name}${r.ok ? "" : `\n  got  ${r.got}\n  want ${r.want}`}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
