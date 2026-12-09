"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import type { Release } from "@/lib/api";
import { FlashPanel } from "./FlashPanel";
import { PreviewPanel } from "./PreviewPanel";
import { StudioPanel } from "./StudioPanel";

/* "Device" tab: one place for everything about the hardware, drawn like a Node-RED flow.
   Click a block (or a chip below the drawing) to see what it is, its pins, what it says to its neighbours, and, for the display,
   a live kiosk preview, and for the USB link, the browser flasher. The code editor and the PlatformIO build sit under "Advanced". */

type Id = "display" | "esp32" | "link" | "ctrl" | "wash" | "dry" | "cloud" | "ota" | "usb";
type Tone = "ui" | "mcu" | "io" | "net" | "tool";

interface NodeDef { id: Id; x: number; y: number; w: number; h: number; tone: Tone; title: string; lines: string[]; planned?: boolean }
const NODES: NodeDef[] = [
  { id: "display", x: 16, y: 148, w: 150, h: 88, tone: "ui", title: "Touch display", lines: ["3.5″ · 320 × 480", "ST7796 + touch"] },
  { id: "esp32", x: 250, y: 112, w: 190, h: 160, tone: "mcu", title: "ESP32 kiosk", lines: ["ESP32-3248S035", "screens · QRIS · timers", "decides what runs"] },
  { id: "ctrl", x: 620, y: 112, w: 190, h: 160, tone: "mcu", title: "Relay controller", lines: ["Arduino Pro Mini", "8 or 16 MHz", "switches the relays", "enforces safety"] },
  { id: "wash", x: 890, y: 52, w: 154, h: 96, tone: "io", title: "Wash relays", lines: ["relays 1 – 2", "A0 · A1"] },
  { id: "dry", x: 890, y: 236, w: 154, h: 96, tone: "io", title: "Dry relays", lines: ["relays 3 – 4", "D7 · D6"] },
  { id: "cloud", x: 190, y: 8, w: 170, h: 62, tone: "net", title: "Backend API", lines: ["Machine API · planned"], planned: true },
  { id: "ota", x: 380, y: 8, w: 170, h: 62, tone: "net", title: "OTA server", lines: ["firmware updates"] },
  { id: "usb", x: 260, y: 318, w: 170, h: 54, tone: "tool", title: "This computer", lines: ["USB flash"] },
];
const BY_ID = Object.fromEntries(NODES.map((n) => [n.id, n])) as Record<Id, NodeDef>;

const TONE: Record<Tone, string> = { ui: "#3b82f6", mcu: "#8b5cf6", io: "#10b981", net: "#f59e0b", tool: "#64748b" };

interface Wire { d: string; id?: Id; labels?: { x: number; y: number; t: string; a?: "start" | "end" }[]; dashed?: boolean }
const port = (n: NodeDef, side: "l" | "r" | "t" | "b", off = 0) =>
  side === "l" ? [n.x, n.y + n.h / 2 + off] : side === "r" ? [n.x + n.w, n.y + n.h / 2 + off] : side === "t" ? [n.x + n.w / 2 + off, n.y] : [n.x + n.w / 2 + off, n.y + n.h];
const curve = (a: number[], b: number[], vertical = false) => {
  if (vertical) { const my = (a[1] + b[1]) / 2; return `M${a[0]},${a[1]} C${a[0]},${my} ${b[0]},${my} ${b[0]},${b[1]}`; }
  const mx = (a[0] + b[0]) / 2;
  return `M${a[0]},${a[1]} C${mx},${a[1]} ${mx},${b[1]} ${b[0]},${b[1]}`;
};
const WIRES: Wire[] = [
  { d: curve(port(BY_ID.display, "r"), port(BY_ID.esp32, "l")), labels: [{ x: 208, y: 180, t: "SPI + touch" }] },
  { d: curve(port(BY_ID.esp32, "r"), port(BY_ID.ctrl, "l")), id: "link", labels: [{ x: 530, y: 174, t: "UART 57600" }, { x: 530, y: 212, t: "JSON + CRC" }] },
  { d: curve(port(BY_ID.ctrl, "r"), port(BY_ID.wash, "l")) },
  { d: curve(port(BY_ID.ctrl, "r"), port(BY_ID.dry, "l")) },
  { d: curve(port(BY_ID.esp32, "t", -30), port(BY_ID.cloud, "b"), true), dashed: true, labels: [{ x: 288, y: 98, t: "Wi-Fi", a: "end" }] },
  { d: curve(port(BY_ID.esp32, "t", 30), port(BY_ID.ota, "b"), true), labels: [{ x: 438, y: 98, t: "Wi-Fi · https", a: "start" }] },
  { d: curve(port(BY_ID.usb, "t"), port(BY_ID.esp32, "b"), true), id: "usb", labels: [{ x: 356, y: 298, t: "USB serial", a: "start" }] },
];

const CHIPS: { id: Id; label: string }[] = [
  { id: "esp32", label: "ESP32" }, { id: "display", label: "Display" }, { id: "link", label: "UART link" }, { id: "ctrl", label: "Relay controller" },
  { id: "wash", label: "Wash relays" }, { id: "dry", label: "Dry relays" }, { id: "ota", label: "OTA server" }, { id: "cloud", label: "Backend API" }, { id: "usb", label: "Flash (USB)" },
];

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="dv-facts">{rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="dv-table"><table>
      <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

const RELAY_ROWS = (from: number, pins: string[], role: string): ReactNode[][] => pins.map((p, i) => [`Relay ${from + i}`, <code key="p">{p}</code>, `relay board IN${from + i}`, role]);

export function DevicePanel({ token, releases, onReleased, onUnauthorized, onOpenTab }: {
  token: string; releases: Release[]; onReleased: () => void; onUnauthorized: () => void; onOpenTab: (t: "backend" | "releases") => void;
}) {
  const [sel, setSel] = useState<Id>("esp32");
  const [advSeen, setAdvSeen] = useState(false);

  const keyPick = (id: Id) => (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(id); } };

  let detail: ReactNode;
  switch (sel) {
    case "display":
      detail = (
        <>
          <section className="card stack">
            <h2>Touch display</h2>
            <p className="muted small">What the customer sees: a 3.5″ portrait screen with a resistive touch layer, driven by the ESP32 over SPI. Below is the real kiosk UI running in your browser, click it like the touch panel.</p>
            <Facts rows={[
              ["Panel", "ST7796, 320 × 480, 16-bit colour"],
              ["SPI pins", <><code>MOSI 13</code> <code>SCLK 14</code> <code>CS 15</code> <code>DC 2</code></>],
              ["Backlight", <code key="b">GPIO 27</code>],
              ["Touch", "resistive controller on its own pins (GPIO 21, 25, 32, 33 are taken)"],
              ["UI", "LVGL 8.3, Indonesian and English, light and dark theme"],
            ]} />
          </section>
          <PreviewPanel token={token} onUnauthorized={onUnauthorized} onStudioChanged={() => {}} />
        </>
      );
      break;
    case "esp32":
      detail = (
        <section className="card stack">
          <h2>ESP32 kiosk</h2>
          <p className="muted small">The brain of the front panel. It shows the screens, runs the payment and cycle timers, and tells the relay controller which relays to switch. It never switches mains power itself.</p>
          <Facts rows={[
            ["Board", "ESP32-3248S035 (4 MB flash, 3.5″ display board)"],
            ["Flash layout", "two OTA slots (min_spiffs), so a failed update falls back to the old firmware"],
            ["Talks to the controller", <><code>GPIO1 (TX)</code> → <code>D0</code> · <code>GPIO3 (RX)</code> ← <code>D1</code></>],
            ["Status LED", <><code>GPIO 4 / 16 / 17</code> (RGB)</>],
            ["Wi-Fi", "set on the device (Settings → Wi-Fi); used for OTA updates and, later, the backend"],
            ["Settings kept", "Wi-Fi, admin PIN, machine id and language survive a firmware update"],
          ]} />
          <div className="row wrap"><button className="btn" onClick={() => setSel("usb")}>Flash this firmware over USB</button><button className="btn ghost" onClick={() => setSel("link")}>How it talks to the controller</button></div>
        </section>
      );
      break;
    case "link":
      detail = (
        <section className="card stack">
          <h2>ESP32 ⇄ relay controller link</h2>
          <p className="muted small">A 3-wire serial line (TX, RX, GND) carrying one small JSON message per line, each ending in a checksum, so a noisy wire can never switch a relay by accident.</p>
          <Facts rows={[
            ["Wires", <><code>GPIO1</code> → <code>D0 (RXI)</code>, <code>GPIO3</code> ← <code>D1 (TXO)</code>, GND ↔ GND</>],
            ["Speed", "57600 baud, 8N1 (an 8 MHz Pro Mini cannot make 115200 accurately); a 5 V Pro Mini needs a divider on D1"],
            ["Message", <>one JSON object per line + <code>*CRC16</code>; bad checksums are ignored</>],
            ["Shared with USB", "GPIO1/3 are also the ESP32's USB console: unplug the Pro Mini TX wire (D1) while flashing the ESP32 over USB, and the ESP32 TX wire while uploading to the Pro Mini"],
          ]} />
          <Table head={["Who → who", "Message", "What it does"]} rows={[
            ["ESP32 → controller", <code key="1">hello</code>, "handshake at start, repeated every 2 s until answered"],
            ["ESP32 → controller", <code key="2">hb</code>, "heartbeat every 1 s; the controller answers with its relay state"],
            ["ESP32 → controller", <code key="3">relay on [1,2] ttl 10</code>, "switch channels on with a time limit; a retry is harmless"],
            ["ESP32 → controller", <code key="4">alloff</code>, "switch everything off"],
            ["controller → ESP32", <code key="5">ack / nack</code>, "command done, or refused with a reason"],
            ["controller → ESP32", <code key="6">evt</code>, "a relay timed out by itself, or fail-safe fired"],
            ["both", <code key="7">ping / pong</code>, "health check in both directions (Settings → Kesehatan relay)"],
          ]} />
        </section>
      );
      break;
    case "ctrl":
      detail = (
        <section className="card stack">
          <h2>Relay controller · Arduino Pro Mini</h2>
          <p className="muted small">A small, separate board that switches the 4 relays safely and reads the two power meters. It obeys the ESP32 but refuses anything unsafe, and switches everything off if the ESP32 stops talking.</p>
          <Facts rows={[
            ["Board", "Arduino Pro Mini, 3.3 V / 8 MHz or 5 V / 16 MHz (ATmega328P, 32 KB flash, 2 KB RAM)"],
            ["Relays", "4 outputs: 1–2 wash machine, 3–4 dryer"],
            ["Power meters", <>two PZEM-014/016 over RS485: <code>D8</code> RX, <code>D9</code> TX</>],
            ["Serial", <><code>D1</code> TX, <code>D0</code> RX (hardware UART)</>],
            ["Programming", "USB-serial adapter on the 6-pin header, at the board's voltage; the board has no USB port"],
          ]} />
          <h3 className="dv-h3">Safety rules it enforces</h3>
          <ol className="dv-list">
            <li>Every relay is <b>off</b> at power-up and after any reset, watchdog included.</li>
            <li>No valid message for <b>3 s</b> → all relays off (fail-safe).</li>
            <li>Every <q>on</q> has a time limit: the relay switches itself off unless refreshed.</li>
            <li>It only speaks when asked (or just after hearing the ESP32), so it stays quiet while the ESP32 is flashed.</li>
          </ol>
          <p className="muted small">The real emergency stop must be a hardware switch that does not depend on any software.</p>
        </section>
      );
      break;
    case "wash":
      detail = (
        <section className="card stack">
          <h2>Wash relays · 1 and 2</h2>
          <p className="muted small">The Pro Mini pins that drive the relay board inputs for the washing machine. When each relay closes is decided by the ESP32 firmware, so the controller itself stays generic.</p>
          <Table head={["Relay", "Pro Mini pin", "Goes to", "Group"]} rows={RELAY_ROWS(1, ["A0", "A1"], "wash")} />
          <p className="muted small">A HIGH pin closes the relay. Test each one from the kiosk, with the loads disconnected first: Settings → Tes relay.</p>
        </section>
      );
      break;
    case "dry":
      detail = (
        <section className="card stack">
          <h2>Dry relays · 3 and 4</h2>
          <p className="muted small">The same controller also runs the dryer, on its own relays. Wash and dry are independent, so a customer can start a dry cycle while the wash is still running.</p>
          <Table head={["Relay", "Pro Mini pin", "Goes to", "Group"]} rows={RELAY_ROWS(3, ["D7", "D6"], "dry")} />
          <p className="muted small">Use an opto-isolated relay board and fuses on the mains side.</p>
        </section>
      );
      break;
    case "ota":
      detail = (
        <section className="card stack">
          <h2>OTA server</h2>
          <p className="muted small">This dashboard&apos;s server. Kiosks check it over https, download a newer firmware, verify it and restart into it. Firmware you send to a node is installed only on that node.</p>
          <Facts rows={[
            ["Releases stored", String(releases.length)],
            ["Checked by the kiosk", "Settings → Info → Update (the kiosk OTA URL is shown on the Overview tab)"],
            ["Safety", "https only, SHA-256 checked, no downgrade, old slot stays as fallback"],
          ]} />
          <div className="row wrap"><button className="btn" onClick={() => onOpenTab("releases")}>Open Releases</button></div>
        </section>
      );
      break;
    case "cloud":
      detail = (
        <section className="card stack">
          <h2>Backend API · planned</h2>
          <p className="muted small">The cloud service that will supply programs and prices, accept QRIS payments and send commands to the kiosk. The kiosk has a field for its address, but the firmware does <b>not</b> call it yet: today the programs are built in.</p>
          <Facts rows={[
            ["Will provide", "programs (name, price, minutes), payment status, remote commands, heartbeat"],
            ["Security", "every request signed with a per-machine secret"],
          ]} />
          <div className="row wrap"><button className="btn" onClick={() => onOpenTab("backend")}>Try it in the Backend tester</button></div>
        </section>
      );
      break;
    case "usb":
      detail = <FlashPanel />;
      break;
  }

  return (
    <div className="stack dv">
      <section className="card dv-card">
        <div className="row between wrap">
          <h2>How the kiosk is built</h2>
          <span className="muted small">Click a block to see its details</span>
        </div>
        <div className="dv-scroll">
          <svg className="dv-svg" viewBox="0 0 1060 384" role="group" aria-label="Block diagram of the kiosk hardware">
            <defs>
              <marker id="dv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="currentColor" /></marker>
            </defs>
            {WIRES.map((w, i) => (
              <g key={i} className={`dv-wire ${w.dashed ? "dashed" : ""} ${w.id && sel === w.id ? "on" : ""}`}>
                <path d={w.d} className="dv-wire-bg" />
                <path d={w.d} className="dv-wire-line" markerEnd="url(#dv-arrow)" />
                {w.id && (
                  <path d={w.d} className="dv-wire-hit" role="button" tabIndex={0} aria-label={w.id === "link" ? "UART link details" : "USB flashing"} onClick={() => setSel(w.id!)} onKeyDown={keyPick(w.id)} />
                )}
                {w.labels?.map((l) => <text key={l.t} x={l.x} y={l.y} textAnchor={l.a ?? "middle"} className="dv-wire-label">{l.t}</text>)}
              </g>
            ))}
            {NODES.map((n) => (
              <g key={n.id} className={`dv-node ${sel === n.id ? "on" : ""} ${n.planned ? "planned" : ""}`} style={{ ["--c" as string]: TONE[n.tone] }}
                 role="button" tabIndex={0} aria-pressed={sel === n.id} aria-label={`${n.title}: ${n.lines.join(", ")}`} onClick={() => setSel(n.id)} onKeyDown={keyPick(n.id)}>
                <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="10" className="dv-box" />
                <path d={`M${n.x},${n.y + 10} a10,10 0 0 1 10,-10 h4 v${n.h} h-4 a10,10 0 0 1 -10,-10 z`} className="dv-stripe" />
                <text x={n.x + 22} y={n.y + 24} className="dv-title">{n.title}</text>
                {n.lines.map((l, i) => <text key={l} x={n.x + 22} y={n.y + 46 + i * 20} className="dv-sub">{l}</text>)}
                <circle cx={n.x} cy={n.y + n.h / 2} r="4.5" className="dv-port" />
                <circle cx={n.x + n.w} cy={n.y + n.h / 2} r="4.5" className="dv-port" />
              </g>
            ))}
          </svg>
        </div>
        <div className="dv-chips" role="tablist" aria-label="Device blocks">
          {CHIPS.map((c) => <button key={c.id} role="tab" aria-selected={sel === c.id} className={`dv-chip ${sel === c.id ? "on" : ""}`} onClick={() => setSel(c.id)}>{c.label}</button>)}
        </div>
      </section>

      {detail}

      <details className="card dv-adv" onToggle={(e) => e.currentTarget.open && setAdvSeen(true)}>
        <summary><strong>Advanced: edit the code and build</strong> <span className="muted small">for developers: Monaco editor, diff, PlatformIO build, add the result to Releases</span></summary>
        {advSeen && <div className="dv-adv-body"><StudioPanel token={token} releases={releases} onReleased={onReleased} onUnauthorized={onUnauthorized} onStudioChanged={() => {}} /></div>}
      </details>
    </div>
  );
}
