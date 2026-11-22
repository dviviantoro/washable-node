// Local helper for the backend tester page: serves the page and forwards /api/machine/v1/* to the backend.
// Why: the backend sends no CORS headers, so a browser page cannot call it directly.
// The proxy never sees or stores a device secret (the page signs the requests); it only relays them.
//   node tools/backend-tester/server.mjs            -> http://127.0.0.1:8787
//   BACKEND_URL=https://staging.example PORT=8790 node tools/backend-tester/server.mjs
import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = (process.env.BACKEND_URL || "https://backend-nirmalah.web.id").replace(/\/+$/, "");
const PORT = Number(process.env.PORT || 8787);
const HOST = "127.0.0.1";
const HTML = ["index.html", "text/html; charset=utf-8"], JS = ["signing.js", "text/javascript; charset=utf-8"];
// same URLs as on the dashboard site (/backend-tester/index.html), plus "/" for convenience
const STATIC = { "/": HTML, "/index.html": HTML, "/backend-tester/index.html": HTML, "/backend-tester/signing.js": JS, "/signing.js": JS };
const FORWARD_REQ = ["x-outlet-id", "x-set-code", "x-role", "x-machine-id", "x-timestamp", "x-nonce", "x-signature", "content-type", "if-none-match"];
const FORWARD_RES = ["content-type", "etag", "x-server-time", "retry-after"];

function send(res, status, body, type = "text/plain; charset=utf-8", extra = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    // refuse requests that did not come from this machine's own page (DNS rebinding, other sites)
    const host = (req.headers.host || "").toLowerCase();
    if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return send(res, 403, "bad host");
    if (req.headers.origin && ![`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`].includes(req.headers.origin)) return send(res, 403, "bad origin");

    const url = req.url || "/";
    if (req.method === "GET" && STATIC[url]) {
      const [file, type] = STATIC[url];
      return send(res, 200, await readFile(path.join(here, file)), type);
    }
    if (url.startsWith("/api/machine/v1/") && (req.method === "GET" || req.method === "POST")) {
      const chunks = [];
      for await (const c of req) { chunks.push(c); if (Buffer.concat(chunks).length > 64 * 1024) return send(res, 413, "too large"); }
      const body = Buffer.concat(chunks);
      const headers = {};
      for (const h of FORWARD_REQ) if (req.headers[h]) headers[h] = String(req.headers[h]);
      const upstream = await fetch(BACKEND + url.slice(4), {   // exact path and query: the page signed them
        method: req.method, headers, body: req.method === "POST" ? body : undefined, redirect: "manual", signal: AbortSignal.timeout(35000),
      });
      const out = {};
      for (const h of FORWARD_RES) { const v = upstream.headers.get(h); if (v) out[h] = v; }
      return send(res, upstream.status, Buffer.from(await upstream.arrayBuffer()), out["content-type"] || "application/json", out);
    }
    send(res, 404, "not found");
  } catch (e) {
    send(res, 502, JSON.stringify({ error: { code: "PROXY_ERROR", message: String(e && e.message || e) } }), "application/json");
  }
});

server.listen(PORT, HOST, () => console.log(`Backend tester: http://${HOST}:${PORT}   (forwarding to ${BACKEND})`));
