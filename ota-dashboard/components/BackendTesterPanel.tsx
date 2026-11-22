"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { RELAY_BASE, newNonce, selfTest, sign } from "@/lib/machine";

/* Try the kiosk Machine API (spec 2026-11-21) from the browser: signs every request with the device secret typed in,
   sends it through the /api/machine/v1 relay (next.config.mjs) and logs everything to the console below.
   Secrets live in this component's state only: never stored, never logged. */

type Role = "washer" | "dryer";
type Cls = "req" | "ok" | "err" | "warn" | "info";
type Line = { id: number; t: string; kind: string; cls: Cls; text: string; long?: string };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
interface Res { status: number; ok: boolean; json: Json; text: string; etag: string }
interface CallOpts { role?: Role; etag?: string; signal?: AbortSignal; quiet?: boolean; retried?: boolean }
interface Cmd { id: string; type: string; expires_at: string; payload?: Record<string, unknown>; state?: string }
interface Per { etag: string; cfgVersion: string; cursor: string; seq: number; cmds: Cmd[] }

const EVENT_TYPES = ["cycle_started", "cycle_done", "cycle_aborted", "door_opened", "door_closed", "fault", "fault_cleared", "power_restored", "button_pressed", "config_applied", "secret_rotated", "boot"];
const TABS = [["link", "Link"], ["menu", "Menu"], ["pay", "Pay"], ["cmd", "Commands"], ["evt", "Events"], ["more", "PIN / FW"]] as const;
const TITLES: Record<string, string> = { link: "Connection", menu: "Choose program", pay: "Pay with QRIS", cmd: "Commands", evt: "Events", more: "Drop-off & firmware" };
const MAX_LINES = 600;
const FW = "tester-1.0";
const rp = (n: unknown) => "Rp " + Number(n || 0).toLocaleString("id-ID");
const mkPer = (): Per => ({ etag: "", cfgVersion: "", cursor: "", seq: 1, cmds: [] });
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const clock = () => { const d = new Date(); return d.toTimeString().slice(0, 8) + "." + String(d.getMilliseconds()).padStart(3, "0"); };
const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

function Rows({ rows }: { rows: [string, unknown][] }) {
  return <dl className="bt-kv">{rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v == null || v === "" ? "-" : String(v)}</dd></div>)}</dl>;
}

export function BackendTesterPanel() {
  const [screen, setScreen] = useState<string>("link");
  const [role, setRole] = useState<Role>("washer");
  const [outlet, setOutlet] = useState("");
  const [setCode, setSetCode] = useState("");
  const [secW, setSecW] = useState("");
  const [secD, setSecD] = useState("");
  const [showSec, setShowSec] = useState(false);
  const [dot, setDot] = useState<"" | "ok" | "bad">("");
  const [last, setLast] = useState("Nothing sent yet.");
  const [lines, setLines] = useState<Line[]>([]);
  const [follow, setFollow] = useState(true);
  const [filters, setFilters] = useState({ req: true, res: true, info: true });
  const [per, setPer] = useState<Record<Role, Per>>({ washer: mkPer(), dryer: mkPer() });
  const [hb, setHb] = useState<Json>(null);
  const [hbEvery, setHbEvery] = useState(20);
  const [autoHb, setAutoHb] = useState(false);
  const [cfg, setCfg] = useState<Json>(null);
  const [program, setProgram] = useState<Json>(null);
  const [pay, setPay] = useState<Json>(null);
  const [armed, setArmed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [wait, setWait] = useState("20");
  const [autoPoll, setAutoPoll] = useState(false);
  const [reason, setReason] = useState("");
  const [evType, setEvType] = useState(EVENT_TYPES[0]);
  const [evCmd, setEvCmd] = useState("");
  const [evData, setEvData] = useState("{}");
  const [pin, setPin] = useState("");
  const [orderCode, setOrderCode] = useState("");
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});

  // mutable mirrors, so async loops always see the current values
  const idRef = useRef({ outlet, setCode, secW, secD, role });
  idRef.current = { outlet, setCode, secW, secD, role };
  const perRef = useRef(per);
  const offsetRef = useRef(0);          // server clock minus local clock, seconds
  const lineId = useRef(0);
  const logEl = useRef<HTMLDivElement>(null);
  const waitRef = useRef(wait);
  waitRef.current = wait;

  const patch = useCallback((r: Role, p: Partial<Per>) => {
    perRef.current = { ...perRef.current, [r]: { ...perRef.current[r], ...p } };
    setPer(perRef.current);
  }, []);

  // ---------- console ----------
  const log = useCallback((kind: string, cls: Cls, text: string, long?: string) => {
    setLines((l) => {
      const next = [...l, { id: ++lineId.current, t: clock(), kind, cls, text, long }];
      return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next;
    });
  }, []);
  const info = useCallback((m: string) => log("INF", "info", m), [log]);
  const fail = useCallback((m: string, long?: string) => log("ERR", "err", m, long), [log]);
  useEffect(() => { if (follow && logEl.current) logEl.current.scrollTop = logEl.current.scrollHeight; }, [lines, follow]);
  useEffect(() => { info("ready. Fill the identity on the Link tab; secrets stay in this tab and are never printed here."); }, [info]);

  // ---------- signed call ----------
  const call = useCallback(async (method: "GET" | "POST", path: string, body: unknown, o: CallOpts = {}): Promise<Res> => {
    const id = idRef.current;
    const r = o.role ?? id.role;
    const secret = (r === "washer" ? id.secW : id.secD).trim();
    if (!id.outlet.trim() || !id.setCode.trim()) throw new Error("fill the outlet id and set code first (Link tab)");
    if (!secret) throw new Error(`the ${r} device secret is empty`);
    const raw = body == null ? "" : JSON.stringify(body);
    const ts = Math.floor(Date.now() / 1000 + offsetRef.current);
    const nonce = newNonce();
    const sg = await sign({ method, path, ts, nonce, body: raw, secretHex: secret });
    const headers: Record<string, string> = { "X-Outlet-Id": id.outlet.trim(), "X-Set-Code": id.setCode.trim(), "X-Role": r, "X-Timestamp": String(ts), "X-Nonce": nonce, "X-Signature": sg.signature };
    if (raw) headers["Content-Type"] = "application/json";
    if (o.etag) headers["If-None-Match"] = o.etag;
    log("REQ", "req", `${method} ${path}   [${r}]  ts=${ts} nonce=${nonce} sig=${sg.signature.slice(0, 12)}…`, raw || undefined);
    const t0 = performance.now();
    let res: Response, text: string;
    try {
      res = await fetch(RELAY_BASE + path, { method, headers, body: raw || undefined, signal: o.signal, cache: "no-store" });
      text = await res.text();
    } catch (e) {
      if (isAbort(e)) { info(`request cancelled: ${method} ${path}`); throw e; }
      setDot("bad"); fail("network error: " + (e instanceof Error ? e.message : String(e))); throw e;
    }
    const ms = Math.round(performance.now() - t0);
    let json: Json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
    const xst = Number(res.headers.get("x-server-time"));
    if (xst) {
      const off = xst - Date.now() / 1000;
      if (Math.abs(off - offsetRef.current) > 1) info(`clock offset to server: ${off >= 0 ? "+" : ""}${off.toFixed(1)} s (applied)`);
      offsetRef.current = off;
    }
    const ok = (res.status >= 200 && res.status < 300) || res.status === 304;
    const code: string | undefined = json?.error?.code;
    const etag = res.headers.get("etag") || "";
    log("RES", ok ? "ok" : "err", `${res.status} ${code || (ok ? "OK" : "")}   ${ms} ms${etag ? "  etag=" + etag : ""}`, text ? (json ? JSON.stringify(json) : text) : undefined);
    setDot(ok ? "ok" : "bad");
    if (!o.quiet) setLast(`${res.status} ${method} ${path}\n\n${json ? JSON.stringify(json, null, 2) : text || "(empty body)"}`);
    if (res.status === 401 && code === "TIMESTAMP_SKEW" && !o.retried) {
      const sv = json?.server_time ?? json?.error?.server_time;
      if (sv) offsetRef.current = Number(sv) - Date.now() / 1000;
      info("TIMESTAMP_SKEW: clock synced from the server, retrying once with a new nonce");
      return call(method, path, body, { ...o, retried: true });
    }
    return { status: res.status, ok, json, text, etag };
  }, [log, info, fail]);

  const run = useCallback((name: string, fn: () => Promise<unknown>) => async () => {
    setBusy(name);
    try { await fn(); } catch (e) { if (!isAbort(e)) fail(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  }, [fail]);

  // ---------- Link ----------
  const doSelfTest = run("self", async () => {
    info("self-test: signing the two vectors from the integration guide");
    const r = await selfTest();
    r.forEach((x) => (x.ok ? log("INF", "ok", `${x.name}: OK`) : fail(`${x.name}: MISMATCH`, `got  ${x.got}\nwant ${x.want}`)));
    setLast(r.map((x) => `${x.ok ? "OK    " : "FAIL  "}${x.name}`).join("\n"));
  });
  const heartbeat = useCallback(async () => {
    const r = idRef.current.role, p = perRef.current[r];
    const res = await call("POST", "/machine/v1/heartbeat", { fw: FW, state: "idle", config_version: p.cfgVersion || "0", last_seq: p.seq - 1 });
    if (res.ok && res.json) {
      setHb(res.json);
      if (res.json.heartbeat_interval_s) setHbEvery(Number(res.json.heartbeat_interval_s));
      if (res.json.config_changed) info("server says config changed: load it on the Menu tab");
      if (res.json.commands_pending) info("server says commands are pending: poll on the Commands tab");
    }
    return res;
  }, [call, info]);
  const hbRef = useRef(heartbeat); hbRef.current = heartbeat;
  const everyRef = useRef(hbEvery); everyRef.current = hbEvery;
  useEffect(() => {
    if (!autoHb) return;
    info("auto heartbeat on");
    let stop = false; let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (stop) return;
      try { await hbRef.current(); } catch { /* already logged */ }
      if (!stop) timer = setTimeout(loop, (everyRef.current || 20) * 1000);
    };
    loop();
    return () => { stop = true; clearTimeout(timer); info("auto heartbeat off"); };
  }, [autoHb, info]);

  // ---------- Menu ----------
  const loadCfg = run("cfg", async () => {
    const r = idRef.current.role, p = perRef.current[r];
    const res = await call("GET", "/machine/v1/config", null, { etag: p.etag });
    if (res.status === 304) { info("config unchanged (304)"); return; }
    if (!res.ok || !res.json) return;
    patch(r, { etag: res.etag || p.etag, cfgVersion: String(res.json.config_version ?? "") });
    setCfg(res.json); setProgram(null);
  });

  // ---------- Pay ----------
  const stage = useRef(0);
  const createPay = run("pay", async () => {
    if (!program) return;
    if (!armed) {                     // two taps: this creates a real payment
      setArmed(true); window.clearTimeout(stage.current); stage.current = window.setTimeout(() => setArmed(false), 5000); return;
    }
    window.clearTimeout(stage.current); setArmed(false);
    const ref = crypto.randomUUID();
    const res = await call("POST", "/machine/v1/payments", { program_id: program.id, client_ref: ref });
    if (res.ok && res.json) { setPay(res.json); info(`payment created (${res.status}), client_ref ${ref}; polling every 2 s`); }
  });
  const cancelPay = run("cancel", async () => {
    if (!pay) return;
    const res = await call("POST", `/machine/v1/payments/${pay.payment_id}/cancel`, null);
    if (res.ok && res.json) setPay(res.json);
  });
  const payId: string | undefined = pay?.payment_id, payStatus: string | undefined = pay?.status;
  useEffect(() => {                   // status poll every 2 s while pending
    if (!payId || payStatus !== "pending") return;
    let stop = false; let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      try {
        const res = await call("GET", `/machine/v1/payments/${payId}`, null, { quiet: true });
        if (res.ok && res.json && !stop) {
          setPay(res.json);
          if (res.json.status !== "pending") { info(`payment ${res.json.status}${res.json.command_id ? ", START command " + res.json.command_id : ""}`); return; }
        }
      } catch { /* logged */ }
      if (!stop) timer = setTimeout(tick, 2000);
    };
    timer = setTimeout(tick, 2000);
    return () => { stop = true; clearTimeout(timer); };
  }, [payId, payStatus, call, info]);
  useEffect(() => {                   // countdown
    if (payStatus !== "pending") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [payStatus]);
  const qrSvg = (() => {
    if (!pay || pay.status !== "pending" || !pay.qr_string) return "";
    try { const q = qrcode(0, "M"); q.addData(String(pay.qr_string)); q.make(); return q.createSvgTag({ cellSize: 4, margin: 4, scalable: true }); } catch { return ""; }
  })();
  const left = pay?.expires_at ? Math.max(0, Math.round((new Date(pay.expires_at).getTime() - (now + offsetRef.current * 1000)) / 1000)) : null;

  // ---------- Commands ----------
  const pollOnce = useCallback(async (signal?: AbortSignal) => {
    const r = idRef.current.role, p = perRef.current[r];
    const res = await call("GET", `/machine/v1/commands?wait=${waitRef.current}${p.cursor ? "&after=" + p.cursor : ""}`, null, { signal, role: r });
    if (res.ok && res.json) {
      const fresh: Cmd[] = (res.json.commands || []).filter((c: Cmd) => !perRef.current[r].cmds.some((x) => x.id === c.id));
      fresh.forEach((c) => info(`command received: ${c.type} ${c.id}`));
      patch(r, { cmds: [...fresh, ...perRef.current[r].cmds], cursor: res.json.next_cursor || perRef.current[r].cursor });
    }
    return res;
  }, [call, info, patch]);
  useEffect(() => {
    if (!autoPoll) return;
    info("live polling on");
    let stop = false; const ctl = new AbortController();
    (async () => {
      while (!stop) {
        try {
          const res = await pollOnce(ctl.signal);
          if (!res.ok || Number(waitRef.current) === 0) await sleep(3000);
        } catch (e) { if (isAbort(e)) break; await sleep(3000); }
      }
    })();
    return () => { stop = true; ctl.abort(); info("live polling off"); };
  }, [autoPoll, pollOnce, info]);
  const ack = async (c: Cmd, status: "started" | "done" | "rejected") => {
    setBusy("ack-" + c.id + status);
    try {
      const body: Record<string, string> = { status, at: new Date(Date.now() + offsetRef.current * 1000).toISOString() };
      if (status === "rejected" && reason.trim()) body.reason = reason.trim();
      const res = await call("POST", `/machine/v1/commands/${c.id}/ack`, body);
      if (res.ok) {
        const r = idRef.current.role;
        patch(r, { cmds: perRef.current[r].cmds.map((x) => (x.id === c.id ? { ...x, state: status } : x)) });
        if (res.json?.refund) info("refund: " + res.json.refund);
      }
    } catch (e) { if (!isAbort(e)) fail(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  };

  // ---------- Events ----------
  const sendEvents = async (list: { type: string; command_id?: string; data?: Record<string, unknown> }[]) => {
    const r = idRef.current.role, p = perRef.current[r];
    let seq = p.seq;
    const events = list.map((e) => {
      const o: Record<string, unknown> = { event_id: crypto.randomUUID(), seq: seq++, type: e.type, at: new Date(Date.now() + offsetRef.current * 1000).toISOString() };
      if (e.command_id) o.command_id = e.command_id;
      if (e.data && Object.keys(e.data).length) o.data = e.data;
      return o;
    });
    const res = await call("POST", "/machine/v1/events", { events });
    if (res.ok && res.json) {
      if (typeof res.json.last_seq === "number") seq = Math.max(seq, res.json.last_seq + 1);
      patch(r, { seq });
      info(`events accepted=${res.json.accepted} duplicates=${res.json.duplicates}`);
    }
  };
  const sendEvent = run("evt", async () => {
    let data: Record<string, unknown> = {};
    if (evData.trim()) { try { data = JSON.parse(evData); } catch { throw new Error("data is not valid JSON"); } }
    await sendEvents([{ type: evType, command_id: evCmd.trim() || undefined, data }]);
  });
  const sendBoot = run("boot", () => sendEvents([{ type: "boot", data: { fw: FW } }, { type: "power_restored" }]));

  // ---------- PIN / firmware ----------
  const startPin = run("pin", async () => {
    if (!/^\d{6}$/.test(pin.trim())) throw new Error("the PIN must be 6 digits");
    if (!orderCode.trim()) throw new Error("enter the order code");
    const res = await call("POST", "/machine/v1/pin/start", { pin: pin.trim(), order_code: orderCode.trim() });
    if (res.ok && res.json?.command_id) info(`START command ${res.json.command_id}: poll the Commands tab`);
  });
  const checkFw = run("fw", () => call("GET", "/machine/v1/firmware/latest", null));

  const copyLog = async () => {
    const txt = lines.map((l) => `${l.t} ${l.kind} ${l.text}${l.long ? "\n" + l.long : ""}`).join("\n");
    try { await navigator.clipboard.writeText(txt); info(`console copied (${lines.length} lines)`); } catch { log("WRN", "warn", "copy failed: select the text by hand"); }
  };

  const cur = per[role];
  const shown = lines.filter((l) => (l.cls === "req" ? filters.req : l.kind === "RES" ? filters.res : filters.info));

  return (
    <section className="bt" data-role={role}>
      <p className="muted small">
        Try the kiosk Machine API with a real outlet's credentials. Requests are signed in your browser and sent through this site's relay; secrets are kept in this tab only. Use a <b>test outlet</b>: creating a payment makes a real payment request.
      </p>
      <div className="bt-grid">
        <div className="bt-phone" aria-label="Kiosk screen">
          <div className="bt-bar"><span className="bt-ttl">{TITLES[screen]}</span><span className="bt-chip">{role}</span><span className={`bt-dot ${dot}`} title="last request" /></div>
          <div className="bt-tabs" role="tablist">
            {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={screen === id} onClick={() => setScreen(id)}>{label}</button>)}
          </div>

          {screen === "link" && (
            <div className="bt-screen">
              <div className="bt-card">
                <h3>Machine identity</h3>
                <label className="bt-f">Outlet id (X-Outlet-Id)<input value={outlet} onChange={(e) => setOutlet(e.target.value)} autoComplete="off" spellCheck={false} placeholder="outlet UUID" /></label>
                <label className="bt-f">Set code (X-Set-Code)<input value={setCode} onChange={(e) => setSetCode(e.target.value)} autoComplete="off" spellCheck={false} placeholder="SET-XXXX" /></label>
                <div className="bt-row"><span className="bt-muted">Role to use</span>
                  <div className="bt-seg" role="group" aria-label="Role">
                    {(["washer", "dryer"] as Role[]).map((r) => <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>{r === "washer" ? "Washer" : "Dryer"}</button>)}
                  </div></div>
                <label className="bt-f">Washer device secret (64 hex)<input type={showSec ? "text" : "password"} value={secW} onChange={(e) => setSecW(e.target.value)} autoComplete="off" spellCheck={false} placeholder="not stored, not logged" /></label>
                <label className="bt-f">Dryer device secret (64 hex)<input type={showSec ? "text" : "password"} value={secD} onChange={(e) => setSecD(e.target.value)} autoComplete="off" spellCheck={false} placeholder="not stored, not logged" /></label>
                <label className="bt-check"><input type="checkbox" checked={showSec} onChange={(e) => setShowSec(e.target.checked)} /> show secrets</label>
              </div>
              <div className="bt-row">
                <button type="button" className="bt-btn alt grow" onClick={doSelfTest} disabled={!!busy}>Self-test signing</button>
                <button type="button" className="bt-btn grow" onClick={run("hb", heartbeat)} disabled={!!busy}>Heartbeat</button>
              </div>
              <label className="bt-check"><input type="checkbox" checked={autoHb} onChange={(e) => setAutoHb(e.target.checked)} /> auto heartbeat (every {hbEvery} s)</label>
              <div className="bt-card"><h3>Server says</h3>
                {hb ? <Rows rows={[["server_time", hb.server_time], ["poll_interval_ms", hb.poll_interval_ms], ["heartbeat_interval_s", hb.heartbeat_interval_s], ["commands_pending", hb.commands_pending], ["config_changed", hb.config_changed], ["firmware_update", hb.firmware_update]]} /> : <span className="bt-muted">no heartbeat yet</span>}
              </div>
            </div>
          )}

          {screen === "menu" && (
            <div className="bt-screen">
              <button type="button" className="bt-btn" onClick={loadCfg} disabled={!!busy}>Load config</button>
              <div className="bt-card"><h3>{cfg?.machine?.label || "Machine"}{cfg?.machine?.kind ? `  (${cfg.machine.kind})` : ""}</h3>
                {cfg ? <Rows rows={[["config_version", cfg.config_version], ["set_code", cfg.machine?.set_code], ["role", cfg.machine?.role], ["capacity_kg", cfg.machine?.capacity_kg], ["outlet", cfg.screen?.outlet_name], ["payment_timeout_s", cfg.payment_timeout_s], ["command_ttl_s", cfg.command_ttl_s], ["paid_command_ttl_s", cfg.paid_command_ttl_s]]} /> : <span className="bt-muted">not loaded</span>}
              </div>
              <div className="bt-card"><h3>Programs (tap to pick)</h3>
                {!cfg && <span className="bt-muted bt-small">Load the config first.</span>}
                {cfg && !(cfg.programs || []).length && <span className="bt-muted bt-small">No programs in the config.</span>}
                {(cfg?.programs || []).map((g: Json) => (
                  <button key={g.id} type="button" className="bt-opt" aria-pressed={program?.id === g.id} onClick={() => { setProgram(g); info("program picked: " + g.id); }}>
                    <span><b>{g.name || g.id}</b><br /><small>{g.minutes ?? "?"} min{g.temp_c ? ` · ${g.temp_c}°C` : ""}{g.relay_profile ? ` · ${g.relay_profile}` : ""}{g.active === false ? " · inactive" : ""}</small></span>
                    <span>{rp(g.price)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {screen === "pay" && (
            <div className="bt-screen">
              <div className="bt-card"><h3>Selected program</h3>
                <div className={program ? "" : "bt-muted"}>{program ? `${program.name || program.id} · ${rp(program.price)} · ${program.minutes} min  (${program.id})` : "Pick one on the Menu tab."}</div></div>
              <div className="bt-row">
                <button type="button" className={`bt-btn grow ${armed ? "warn" : "go"}`} onClick={createPay} disabled={!program || payStatus === "pending" || !!busy}>{armed ? "Tap again: this creates a real payment" : "Create QRIS payment"}</button>
                <button type="button" className="bt-btn stop" onClick={cancelPay} disabled={payStatus !== "pending" || !!busy}>Cancel</button>
              </div>
              {pay?.status === "pending" && pay.qr_string && (qrSvg
                ? <div className="bt-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
                : <div className="bt-qr raw">{String(pay.qr_string)}</div>)}
              {payStatus === "pending" && left != null && <div className="bt-big">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</div>}
              {payStatus === "paid" && <div className="bt-big sm">Paid. Waiting for the machine (poll commands)</div>}
              <div className="bt-card"><h3>Payment</h3>
                {pay ? <Rows rows={[["status", pay.status], ["amount", rp(pay.amount)], ["list_price", rp(pay.list_price)], ["payment_id", pay.payment_id], ["order_id", pay.order_id], ["expires_at", pay.expires_at], ["paid_at", pay.paid_at], ["command_id", pay.command_id]]} /> : <span className="bt-muted">none yet</span>}
              </div>
            </div>
          )}

          {screen === "cmd" && (
            <div className="bt-screen">
              <div className="bt-row">
                <label className="bt-f grow">Wait<select value={wait} onChange={(e) => setWait(e.target.value)}><option value="0">0 s (answer now)</option><option value="5">5 s</option><option value="20">20 s (long-poll)</option></select></label>
                <button type="button" className="bt-btn grow" onClick={run("poll", () => pollOnce())} disabled={!!busy}>Poll once</button>
              </div>
              <div className="bt-row"><label className="bt-check"><input type="checkbox" checked={autoPoll} onChange={(e) => setAutoPoll(e.target.checked)} /> keep polling (live)</label><span className="bt-muted bt-small">cursor: <code>{cur.cursor || "-"}</code></span></div>
              <label className="bt-f">Reason (for “rejected”)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. door_open" autoComplete="off" /></label>
              {!cur.cmds.length && <span className="bt-muted bt-small">No commands yet for {role}. Pay for a program, then poll.</span>}
              {cur.cmds.map((c) => (
                <div key={c.id} className="bt-cmd">
                  <div className="bt-row"><b>{c.type}</b><span className="bt-pill">{c.state || "received"}</span></div>
                  <div className="bt-small bt-muted bt-mono">{c.id}{"\n"}expires {c.expires_at}{"\n"}{JSON.stringify(c.payload || {})}</div>
                  <div className="bt-row">
                    {(["started", "done", "rejected"] as const).map((s) => <button key={s} type="button" className={`bt-btn sm ${s === "started" ? "go" : s === "rejected" ? "stop" : ""}`} onClick={() => ack(c, s)} disabled={!!busy}>{s}</button>)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {screen === "evt" && (
            <div className="bt-screen">
              <div className="bt-card">
                <label className="bt-f">Event type<select value={evType} onChange={(e) => setEvType(e.target.value)}>{EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
                <label className="bt-f">Command id (optional)<input value={evCmd} onChange={(e) => setEvCmd(e.target.value)} autoComplete="off" spellCheck={false} /></label>
                <label className="bt-f">data (JSON, optional)<textarea value={evData} onChange={(e) => setEvData(e.target.value)} rows={3} spellCheck={false} /></label>
                <span className="bt-muted bt-small">next seq ({role}): <b className="bt-mono">{cur.seq}</b></span>
              </div>
              <div className="bt-row"><button type="button" className="bt-btn grow" onClick={sendEvent} disabled={!!busy}>Send event</button><button type="button" className="bt-btn alt grow" onClick={sendBoot} disabled={!!busy}>Boot + power_restored</button></div>
            </div>
          )}

          {screen === "more" && (
            <div className="bt-screen">
              <div className="bt-card"><h3>Drop-off order</h3>
                <label className="bt-f">PIN (6 digits)<input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="off" placeholder="123456" /></label>
                <label className="bt-f">Order code<input value={orderCode} onChange={(e) => setOrderCode(e.target.value)} autoComplete="off" placeholder="ORD-AB12" /></label>
                <button type="button" className="bt-btn" onClick={startPin} disabled={!!busy}>Start with PIN</button></div>
              <div className="bt-card"><h3>Firmware</h3><button type="button" className="bt-btn alt" onClick={checkFw} disabled={!!busy}>Check latest</button></div>
            </div>
          )}
        </div>

        <aside className="bt-side">
          <div><h2>Last response</h2><pre>{last}</pre></div>
          <div><h2>Suggested order</h2>
            <ol>
              <li>Fill the identity, then <b>Self-test signing</b>: both guide vectors must say OK.</li>
              <li><b>Heartbeat</b>. A 200 answer means the secret and the clock are right.</li>
              <li><b>Menu</b>: load the config and pick a program.</li>
              <li><b>Pay</b>: create the QRIS payment (test outlet only). The status is polled every 2 s.</li>
              <li><b>Commands</b>: once paid, poll for the START command, then send <i>started</i> and <i>done</i>.</li>
              <li><b>Events</b>: send <code>cycle_started</code>, <code>cycle_done</code>, <code>boot</code> and so on.</li>
            </ol>
            <p className="muted small" style={{ marginTop: 8 }}>Auto heartbeat and live polling keep running while you look at other tabs, and stop when you sign out or reload.</p>
          </div>
        </aside>
      </div>

      <div className="bt-console" aria-label="Console log">
        <header>
          <span className="bt-live" title="live" /><b>Console</b><span className="bt-dim">{lines.length} lines</span>
          {(["req", "res", "info"] as const).map((k) => <label key={k} className="bt-flt"><input type="checkbox" checked={filters[k]} onChange={(e) => setFilters({ ...filters, [k]: e.target.checked })} /> {k === "req" ? "requests" : k === "res" ? "responses" : "info"}</label>)}
          <span style={{ flex: 1 }} />
          <label className="bt-flt"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> follow</label>
          <button type="button" className="bt-sm" onClick={copyLog}>Copy</button>
          <button type="button" className="bt-sm" onClick={() => { setLines([]); setOpen({}); }}>Clear</button>
        </header>
        <div className="bt-log" ref={logEl} role="log" aria-live="off">
          {shown.map((l) => {
            const long = l.long && !open[l.id] && l.long.length > 240 ? l.long.slice(0, 240) : l.long;
            return (
              <div key={l.id} className={`bt-ln ${l.cls}`}>
                <span className="t">{l.t}</span><span className="k">{l.kind}</span>
                <span className="m">{l.text}{long ? "\n" + long : ""}{l.long && l.long.length > 240 && !open[l.id] && <> <a href="#more" className="more" onClick={(e) => { e.preventDefault(); setOpen({ ...open, [l.id]: true }); }}>…more</a></>}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
