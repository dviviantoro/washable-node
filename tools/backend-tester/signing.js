// Request signing for the Washable Kiosk / IoT API (spec 2026-11-21).
//   message   = METHOD "\n" PATH_WITH_QUERY "\n" X-Timestamp "\n" X-Nonce "\n" sha256hex(raw body)
//   signature = hex(HMAC_SHA256(key = bytes.fromhex(device_secret), message))
// Works in a browser (global `KioskSigning`) and in Node (module.exports), so the same code is unit-tested.
(function (root) {
  "use strict";
  var subtle = (root.crypto || require("node:crypto").webcrypto).subtle;
  var getRandomValues = (root.crypto || require("node:crypto").webcrypto).getRandomValues.bind(root.crypto || require("node:crypto").webcrypto);
  var enc = new TextEncoder();

  function toHex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }
  function fromHex(s) {
    if (typeof s !== "string" || s.length === 0 || s.length % 2 || !/^[0-9a-fA-F]+$/.test(s)) throw new Error("device secret must be hex (even number of 0-9a-f)");
    var out = new Uint8Array(s.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
    return out;
  }
  async function sha256hex(text) { return toHex(await subtle.digest("SHA-256", enc.encode(text))); }

  // A fresh nonce for every request, retries included: 16 lowercase hex characters.
  function newNonce() { var b = new Uint8Array(8); getRandomValues(b); return toHex(b); }

  async function sign(o) {
    var bodyHash = await sha256hex(o.body || "");
    var message = [o.method, o.path, String(o.ts), o.nonce, bodyHash].join("\n");
    var key = await subtle.importKey("raw", fromHex(o.secretHex), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    var signature = toHex(await subtle.sign("HMAC", key, enc.encode(message)));
    return { message: message, bodyHash: bodyHash, signature: signature };
  }

  // The two vectors from the integration guide (secret 000102...1f).
  var SECRET = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
  var VECTORS = [
    { name: "vector 1 (POST /events)", method: "POST", path: "/machine/v1/events", ts: 1795000000, nonce: "a1b2c3d4e5f60718", body: '{"events":[]}',
      bodyHash: "24de1c4a19c43ad41b013f13dcd858c17b0daa7f33a53f19913e5b11366d1c2e", signature: "e8b7655fa5c5c19c59402a3f5900760ea07cbb343100bdd5db1467be0295c821" },
    { name: "vector 2 (GET /commands)", method: "GET", path: "/machine/v1/commands?wait=20&after=c_000123", ts: 1795000005, nonce: "00112233445566778899aabbccddeeff", body: "",
      bodyHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", signature: "8c0a8e007b8775fe3d1c9303640fa654c757e676b92e1ab08f132252d7d95fbe" }
  ];
  async function selfTest() {
    var out = [];
    for (var i = 0; i < VECTORS.length; i++) {
      var v = VECTORS[i];
      var r = await sign({ method: v.method, path: v.path, ts: v.ts, nonce: v.nonce, body: v.body, secretHex: SECRET });
      out.push({ name: v.name, ok: r.bodyHash === v.bodyHash && r.signature === v.signature, got: r.signature, want: v.signature });
    }
    return out;
  }

  var api = { sign: sign, sha256hex: sha256hex, newNonce: newNonce, selfTest: selfTest, toHex: toHex, fromHex: fromHex };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.KioskSigning = api;
})(typeof window !== "undefined" ? window : globalThis);
