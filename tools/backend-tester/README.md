# Backend tester

A one-page tool to try the Washable Kiosk / IoT API (`/machine/v1`, spec 2026-11-21) from a PC, before the ESP32 firmware has a client for it.
The page looks like the kiosk screen (same palette; blue = washer, orange = dryer) and has a live console at the bottom that shows every request and response.

```
node tools/backend-tester/server.mjs          # then open http://127.0.0.1:8787
BACKEND_URL=https://staging.example PORT=8790 node tools/backend-tester/server.mjs
```

Node 22, no dependencies. The QR picture uses a library from cdnjs (without internet the raw `qr_string` is shown instead).

## What you need

From the backend team: the outlet id (UUID), the set code (`SET-XXXX`), and the two device secrets (64 hex characters each, washer and dryer). Use a **staging/test outlet**: "Create QRIS payment" creates a real payment request.

## How it works

- `signing.js` builds `X-Signature` = HMAC-SHA256 of `METHOD\nPATH_WITH_QUERY\nX-Timestamp\nX-Nonce\nsha256hex(body)` with the secret as bytes. The same file runs in the browser and in Node; "Self-test signing" checks it against the two vectors in the integration guide.
- The backend sends no CORS headers, so `server.mjs` serves the page and relays `/api/machine/v1/*` to the backend. It binds to `127.0.0.1`, accepts only that host/origin, only forwards the API headers, and never sees a secret (the page signs).
- Secrets live only in the page's memory: not saved, not logged. Close the tab and they are gone.
- The clock is taken from `X-Server-Time` on every answer. On `TIMESTAMP_SKEW` the page re-syncs and retries once with a new nonce.

## Tabs

Link (identity, self-test, heartbeat, auto heartbeat) · Menu (`GET /config` with ETag, pick a program) · Pay (`POST /payments`, QR, 2 s status poll, cancel) · Commands (`GET /commands` long-poll, ack started/done/rejected) · Events (`POST /events`) · PIN / FW (`POST /pin/start`, `GET /firmware/latest`).
