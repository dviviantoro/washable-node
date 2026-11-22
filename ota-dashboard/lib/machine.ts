// Request signing for the Washable Kiosk / IoT API (spec 2026-11-21), used by the "Backend tester" tab.
//   message   = METHOD "\n" PATH_WITH_QUERY "\n" X-Timestamp "\n" X-Nonce "\n" sha256hex(raw body)
//   signature = hex(HMAC_SHA256(key = bytes.fromhex(device_secret), message))
// Plain TypeScript with no imports, so scripts/check-signing.mjs can run the same code under Node.

/** Same-origin path that next.config.mjs rewrites to the backend (the API sends no CORS headers). */
export const RELAY_BASE = "/api";

const enc = new TextEncoder();

export function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(s: string): Uint8Array {
  if (s.length === 0 || s.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(s)) throw new Error("device secret must be hex (an even number of 0-9a-f)");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function sha256hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

/** A fresh nonce for every request, retries included: 16 lowercase hex characters. */
export function newNonce(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(8)).buffer as ArrayBuffer);
}

export interface SignInput { method: string; path: string; ts: number; nonce: string; body: string; secretHex: string }
export interface SignOutput { message: string; bodyHash: string; signature: string }

export async function sign(o: SignInput): Promise<SignOutput> {
  const bodyHash = await sha256hex(o.body);
  const message = [o.method, o.path, String(o.ts), o.nonce, bodyHash].join("\n");
  const key = await crypto.subtle.importKey("raw", fromHex(o.secretHex) as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return { message, bodyHash, signature: toHex(await crypto.subtle.sign("HMAC", key, enc.encode(message))) };
}

// The two vectors from the integration guide (secret 000102...1f). Not a real secret.
const SECRET = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const VECTORS = [
  { name: "vector 1 (POST /events)", method: "POST", path: "/machine/v1/events", ts: 1795000000, nonce: "a1b2c3d4e5f60718", body: '{"events":[]}',
    bodyHash: "24de1c4a19c43ad41b013f13dcd858c17b0daa7f33a53f19913e5b11366d1c2e", signature: "e8b7655fa5c5c19c59402a3f5900760ea07cbb343100bdd5db1467be0295c821" },
  { name: "vector 2 (GET /commands)", method: "GET", path: "/machine/v1/commands?wait=20&after=c_000123", ts: 1795000005, nonce: "00112233445566778899aabbccddeeff", body: "",
    bodyHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", signature: "8c0a8e007b8775fe3d1c9303640fa654c757e676b92e1ab08f132252d7d95fbe" },
];

export async function selfTest(): Promise<{ name: string; ok: boolean; got: string; want: string }[]> {
  const out = [];
  for (const v of VECTORS) {
    const r = await sign({ method: v.method, path: v.path, ts: v.ts, nonce: v.nonce, body: v.body, secretHex: SECRET });
    out.push({ name: v.name, ok: r.bodyHash === v.bodyHash && r.signature === v.signature, got: r.signature, want: v.signature });
  }
  return out;
}
