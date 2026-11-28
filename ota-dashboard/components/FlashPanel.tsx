"use client";

import { createElement, useEffect, useState } from "react";
import { fmtBytes } from "@/lib/format";

/* Flash the kiosk firmware over USB straight from the browser (Web Serial, Chrome / Edge on a desktop).
   The files live in public/flash/ and are written by scripts/build-flash.sh; <esp-web-install-button> (ESP Web Tools,
   bundled and pinned in package.json, nothing is loaded from a CDN) does the flashing. Nothing is sent to a server. */

interface Manifest { name: string; version: string; builds: { chipFamily: string; parts: { path: string; offset: number }[] }[] }
type Info = { version: string; bytes: number; offsets: string[] } | "missing";

export function FlashPanel() {
  const [info, setInfo] = useState<Info | null>(null);
  const [serial, setSerial] = useState<boolean | null>(null);
  const [secure, setSecure] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSerial("serial" in navigator);
    setSecure(window.isSecureContext);
    let alive = true;
    // registers <esp-web-install-button>; imported here (not at the top) because it needs the browser
    import("esp-web-tools/dist/web/install-button.js").then(() => alive && setReady(true)).catch(() => alive && setReady(false));
    (async () => {
      try {
        const res = await fetch("/flash/manifest.json", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const m = (await res.json()) as Manifest;
        const parts = m.builds[0].parts;
        const sizes = await Promise.all(parts.map(async (p) => {
          const r = await fetch(`/flash/${p.path}`, { method: "HEAD", cache: "no-store" });
          return Number(r.headers.get("content-length") || 0);
        }));
        if (alive) setInfo({ version: m.version, bytes: sizes.reduce((a, b) => a + b, 0), offsets: parts.map((p) => `${p.path} @ 0x${p.offset.toString(16)}`) });
      } catch {
        if (alive) setInfo("missing");
      }
    })();
    return () => { alive = false; };
  }, []);

  const usable = serial === true && secure && info !== null && info !== "missing" && ready;

  return (
    <section className="card flash">
      <div className="flash-head">
        <h2>Flash firmware over USB</h2>
        {info && info !== "missing" && <span className="pill">v{info.version} · {fmtBytes(info.bytes)}</span>}
      </div>
      <p className="muted small">
        Put the kiosk&apos;s firmware on an ESP32-3248S035 board from this page: no PlatformIO, no cable software. Use <strong>Chrome or Edge on a computer</strong> (Firefox, Safari and phones can&apos;t talk to USB serial ports).
      </p>

      {serial === false && <p className="alert warn" role="alert">This browser has no Web Serial. Open this page in Chrome or Edge on a desktop or laptop.</p>}
      {serial !== false && !secure && <p className="alert warn" role="alert">Web Serial only works on https:// pages (or localhost). Open the dashboard over https.</p>}
      {info === "missing" && <p className="alert error" role="alert">The firmware files are missing. Run <code>ota-dashboard/scripts/build-flash.sh</code> and redeploy.</p>}

      <div className="flash-go">
        {createElement(
          "esp-web-install-button",
          { manifest: "/flash/manifest.json" },
          createElement("button", { slot: "activate", className: "btn primary", disabled: !usable }, "Connect and flash"),
          createElement("span", { slot: "unsupported", className: "muted small" }, "This browser can't flash over USB."),
          createElement("span", { slot: "not-allowed", className: "muted small" }, "Open the dashboard over https to flash."),
        )}
      </div>

      <ol className="flash-steps">
        <li>Plug the board into this computer with a USB data cable. Close any serial monitor that has the port open.</li>
        <li>Press <strong>Connect and flash</strong> and pick the board&apos;s port (often &quot;CP210x&quot; or &quot;USB Serial&quot;).</li>
        <li>New or unknown board: tick <strong>Erase device</strong> to start clean (Wi-Fi, admin PIN and settings are wiped). Updating a working kiosk: leave it unticked and its settings stay.</li>
        <li>Wait for 100 % (about a minute). The kiosk restarts on its own. If the connect step fails, hold the <strong>BOOT</strong> button while pressing Connect.</li>
      </ol>

      {info && info !== "missing" && (
        <details className="flash-details">
          <summary className="muted small">What gets written</summary>
          <ul className="small muted">
            {info.offsets.map((o) => <li key={o}><code>{o}</code></li>)}
          </ul>
          <p className="small muted">Checksums: <a href="/flash/SHA256SUMS">SHA256SUMS</a>. Layout: ESP32, 4 MB, <code>min_spiffs</code> partitions (two OTA slots), same as the over-the-air updates use.</p>
        </details>
      )}
    </section>
  );
}
