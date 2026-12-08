#!/usr/bin/env python3
"""Host-side test of the relay controller protocol core: python3 promini-relay/test/test_controller.py"""
import json, pathlib, subprocess, sys

here = pathlib.Path(__file__).resolve().parent
root = here.parents[1]                     # repo root (promini-relay/test -> promini-relay -> repo)
binpath = here / "host_test_bin"
subprocess.run(["c++", "-std=c++11", "-Wall", "-Wextra", "-I", str(root / "shared" / "relay_proto"),
                str(here / "host_main.cpp"), "-o", str(binpath)], check=True)

def crc16(b, crc=0xFFFF):
    for x in b:
        crc ^= x << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc
def frame(j): return "%s*%04X" % (j, crc16(j.encode()))
def parse(line):
    assert line.startswith("TX "), line
    f = line[3:].rstrip("\n")
    body, crc = f.rsplit("*", 1)
    assert int(crc, 16) == crc16(body.encode()), "reply CRC wrong: " + f
    return json.loads(body)

def run(steps):
    """steps: list of (ms, text|None, 'tick'|'line'). returns list of output lines"""
    inp = ""
    for ms, text in steps:
        if ms == "rs485": inp += "RS485 %s\n" % text                         # bytes arriving from the meters
        else: inp += ("TICK %d\n" % ms) if text is None else ("T%d %s\n" % (ms, text))
    out = subprocess.run([str(binpath)], input=inp, capture_output=True, text=True, timeout=10).stdout.splitlines(True)
    return out
def tx(out): return [parse(l) for l in out if l.startswith("TX ")]
def rel(out): return [tuple(map(int, l.split()[1:])) for l in out if l.startswith("RELAY")]

fails = 0
def check(name, cond, extra=""):
    global fails
    print(("PASS " if cond else "FAIL ") + name + ((" -> " + str(extra)) if (not cond and extra != "") else ""))
    if not cond: fails += 1

HELLO = frame('{"v":1,"id":1,"t":"cmd","op":"hello","fw":"1.1.0","machine":"03"}')
# known-good frames produced by an independent implementation (python) and listed in docs/relay-protocol.md
check("doc frame hello has CRC F787", HELLO.endswith("*F787"))
check("doc frame hb has CRC 9ADA", frame('{"v":1,"t":"hb","seq":42}').endswith("*9ADA"))
check("doc frame relay has CRC EA17", frame('{"v":1,"id":12,"t":"cmd","op":"relay","on":[1,2],"off":[3,4],"ttl":10}').endswith("*EA17"))

# 1. boot: all relays off (4 RELAY lines), nothing transmitted
out = run([(0, None)])
check("boot: 4 relays driven off, silent", len(rel(out)) == 4 and all(o == 0 for _, o in rel(out)) and not tx(out))

# 2. hello
out = run([(100, HELLO)]); r = tx(out)
check("hello -> ack with fw/relays", len(r) == 1 and r[0]["t"] == "ack" and r[0]["id"] == 1 and r[0]["fw"] == "0.1.0" and r[0]["relays"] == 4 and r[0]["rst"] == "iwdg" and r[0]["bad"] == 0, r)


# 2b. health check, both directions
out = run([(100, HELLO), (200, frame('{"v":1,"t":"ping","n":7}'))]); r = tx(out)
check("ESP32->relay controller ping answered with the same number", any(x.get("t") == "pong" and x.get("n") == 7 for x in r), r)
out = run([(100, HELLO), (300, frame('{"v":1,"id":5,"t":"cmd","op":"health"}'))]); r = tx(out)
h = [x for x in r if x.get("id") == 5]
check("health reply has counters", h and h[0]["rx"] == 2 and h[0]["bad"] == 0 and h[0]["rst"] == "iwdg" and "vdd" in h[0] and "temp" in h[0], r)
ev = [(100, HELLO), (1000, frame('{"v":1,"id":6,"t":"cmd","op":"selftest","n":10}'))]
for k in range(1, 11):                                  # the controller pings at 1100, 1200 ... 2000; we answer 20 ms later
    ev += [(1000 + 100 * k, None), (1020 + 100 * k, frame('{"v":1,"t":"pong","n":%d}' % k))]
ev += [(2100, frame('{"v":1,"t":"hb","seq":1}')), (2200, None)]
r = tx(run(ev))
pings = [x["n"] for x in r if x.get("t") == "ping"]
st = [x for x in r if x.get("e") == "selftest"]
check("relay controller->ESP32 self-test sends 10 pings", pings == list(range(1, 11)), pings)
check("self-test result: 10/10 ok, rtt ~20 ms", st and st[0]["ok"] == 10 and st[0]["n"] == 10 and 15 <= st[0]["rtt"] <= 25, st)
ev2 = [(100, HELLO), (1000, frame('{"v":1,"id":6,"t":"cmd","op":"selftest","n":5}'))]
for k in range(1, 6):                                   # pings 1..5; only 1 and 3 are answered
    ev2 += [(1000 + 100 * k, None)]
    if k in (1, 3): ev2 += [(1020 + 100 * k, frame('{"v":1,"t":"pong","n":%d}' % k))]
ev2 += [(1700, frame('{"v":1,"t":"hb","seq":1}')), (2400, frame('{"v":1,"t":"hb","seq":2}')), (2600, None)]
st2 = [x for x in tx(run(ev2)) if x.get("e") == "selftest"]
check("self-test with lost pongs reports 2/5", st2 and st2[0]["ok"] == 2 and st2[0]["n"] == 5, st2)
bad = [x for x in tx(run([(100, HELLO), (300, frame('{"v":1,"id":8,"t":"cmd","op":"selftest","n":99}'))])) if x.get("id") == 8]
check("self-test with a bad count is refused", bad and bad[0]["t"] == "nack" and bad[0]["err"] == "args", bad)

# 3. relay on with ttl, ttl expiry, evt
cmd = frame('{"v":1,"id":12,"t":"cmd","op":"relay","on":[1,2],"off":[3,4],"ttl":10}')
hbs = [(ms, frame('{"v":1,"t":"hb","seq":%d}' % (ms // 1000))) for ms in range(2000, 11000, 1000)]   # ESP32 sends 1 per second
out = run([(100, HELLO), (1000, cmd)] + hbs + [(10900, frame('{"v":1,"t":"hb","seq":10}')), (11100, None)])
t = tx(out)
acks = [x for x in t if x.get("id") == 12]
check("relay cmd ack mask=3", acks and acks[0]["ok"] == 1 and acks[0]["mask"] == 3, t)
on_calls = [(c, o) for c, o in rel(out)[4:] if o == 1]
check("relays 1 and 2 switched on", (1, 1) in on_calls and (2, 1) in on_calls, rel(out))
evts = [x for x in t if x.get("t") == "evt" and x.get("e") == "relay"]
check("ttl expiry switches both off + evt why=ttl", len(evts) == 2 and all(e["why"] == "ttl" for e in evts), t)
check("hb pong carries mask", [x for x in t if x.get("t") == "hb"][0]["mask"] == 3)
check("no failsafe while heartbeats keep coming", not [x for x in t if x.get("e") == "failsafe"], t)

# 4. heartbeat loss -> failsafe; evt after the link returns
out = run([(100, HELLO), (1000, frame('{"v":1,"id":2,"t":"cmd","op":"relay","on":[4],"ttl":100}')),
           (2000, frame('{"v":1,"t":"hb","seq":1}')), (5500, None), (8000, frame('{"v":1,"t":"hb","seq":2}'))])
t = tx(out)
check("no heartbeat for 3 s -> relay 4 switched off", (4, 0) in rel(out)[5:], rel(out))
fs = [x for x in t if x.get("e") == "failsafe"]
check("failsafe event sent after the link returns", len(fs) == 1 and fs[0]["mask"] == 0, t)

# 5. errors
def errs(payload):
    t = tx(run([(100, HELLO), (200, frame(payload))]))
    return t[-1]
check("channel 9 -> nack bad_ch", errs('{"v":1,"id":5,"t":"cmd","op":"relay","on":[9],"ttl":5}').get("err") == "bad_ch")
check("channel 5 (there are 4 relays) -> nack bad_ch", errs('{"v":1,"id":5,"t":"cmd","op":"relay","on":[5],"ttl":5}').get("err") == "bad_ch")
check("off of a channel that does not exist -> nack bad_ch", errs('{"v":1,"id":5,"t":"cmd","op":"relay","off":[8]}').get("err") == "bad_ch")
out = run([(100, HELLO), (200, frame('{"v":1,"id":5,"t":"cmd","op":"relay","on":[1,5],"ttl":5}'))])
check("a refused command switches nothing", not [1 for c, o in rel(out) if o], rel(out))
check("missing ttl -> nack ttl", errs('{"v":1,"id":6,"t":"cmd","op":"relay","on":[1]}').get("err") == "ttl")
check("ttl too long -> nack ttl", errs('{"v":1,"id":7,"t":"cmd","op":"relay","on":[1],"ttl":99999}').get("err") == "ttl")
check("same channel in on+off -> nack conflict", errs('{"v":1,"id":8,"t":"cmd","op":"relay","on":[1],"off":[1],"ttl":5}').get("err") == "conflict")
check("unknown op -> nack op", errs('{"v":1,"id":9,"t":"cmd","op":"fly"}').get("err") == "op")
check("relay without args -> nack args", errs('{"v":1,"id":10,"t":"cmd","op":"relay"}').get("err") == "args")
r = errs('{"v":1,"id":11,"t":"cmd","op":"relay","on":[1],"ttl":5}')
check("nack echoes id on errors", errs('{"v":1,"id":8,"t":"cmd","op":"relay","on":[1],"off":[1],"ttl":5}').get("id") == 8)

# 6. alloff
out = run([(100, HELLO), (200, frame('{"v":1,"id":3,"t":"cmd","op":"relay","on":[1,2,3],"ttl":50}')), (300, frame('{"v":1,"id":4,"t":"cmd","op":"alloff"}'))])
t = tx(out)
check("alloff -> mask 0 and relays off", t[-1]["mask"] == 0 and (1, 0) in rel(out)[4:], t)

# 7. silence / garbage handling
out = run([(100, "LED: ready"), (150, "ets Jul 29 2019 12:21:46"), (200, '{"v":1,"t":"hb","seq":1}*0000')])
check("silent before the first valid frame (log lines and bad CRC)", not tx(out), tx(out))
out = run([(100, HELLO), (200, '{"v":1,"t":"hb","seq":1}*0000')])
check("bad CRC after link -> nack crc", tx(out)[-1].get("err") == "crc")
out = run([(100, HELLO), (300, "garbage {{{ not a frame")])
check("non-frame text ignored", len(tx(out)) == 1)

# 8. does not speak for a long-gone ESP32 (flash/USB time)
out = run([(100, HELLO), (200, frame('{"v":1,"id":2,"t":"cmd","op":"relay","on":[1],"ttl":30}')), (40000, None)])
t = tx(out)
check("no spontaneous events once the ESP32 has been silent > 10 s", not [x for x in t if x.get("t") == "evt"], t)
check("...but the relay is still switched off (failsafe)", (1, 0) in rel(out)[5:], rel(out))

# 9. power meters (PZEM-014/016, Modbus-RTU)
def mcrc(b):
    c = 0xFFFF
    for x in b:
        c ^= x
        for _ in range(8): c = (c >> 1) ^ 0xA001 if c & 1 else c >> 1
    return c
def modbus(hexbytes):
    b = bytes.fromhex(hexbytes)
    return (b + mcrc(b).to_bytes(2, "little")).hex().upper()
def answer(addr, dv, ma, dw, wh, dhz, pf):                       # reply to "read input registers 0..9", low word first
    regs = [dv, ma & 0xFFFF, ma >> 16, dw & 0xFFFF, dw >> 16, wh & 0xFFFF, wh >> 16, dhz, pf, 0]
    return modbus("%02X0414" % addr + "".join("%04X" % r for r in regs))
def ask(n): return frame('{"v":1,"t":"meter","n":%d}' % n)
def meter(out, n): return [x for x in tx(out) if x.get("t") == "meter" and x["n"] == n]
def bus(out): return [l.split()[1] for l in out if l.startswith("BUS ")]

example = answer(1, 2200, 1000, 2200, 0, 500, 100)
check("test answer matches the datasheet's example bytes", example.startswith("010414089803E8000008980000000000" + "0001F400640000"), example)
out = run([(100, HELLO), ("rs485", example), (150, None), (200, ask(1))])
check("meter 1 is asked with the well-known frame 01 04 00 00 00 0A 70 0D", bus(out)[:1] == ["01040000000A700D"], bus(out))
r = meter(out, 1)
check("datasheet example: 220.0 V, 1.000 A, 220.0 W, 50.0 Hz, PF 1.00",
      r and r[0] == {"v": 1, "t": "meter", "n": 1, "live": 1, "dv": 2200, "ma": 1000, "dw": 2200, "wh": 0, "dhz": 500, "pf": 100}, r)
r = meter(run([(100, HELLO), ("rs485", answer(1, 2301, 100000, 230000, 9999999, 499, 98)), (150, None), (200, ask(1))]), 1)
check("32-bit values (high word) come through", r and (r[0]["ma"], r[0]["dw"], r[0]["wh"]) == (100000, 230000, 9999999), r)
r = meter(run([(100, HELLO), ("rs485", "01040000000A700D00FF01" + example), (150, None), (200, ask(1))]), 1)
check("an echo of the request and noise before the answer are skipped", r and r[0]["live"] == 1 and r[0]["dv"] == 2200, r)
broken = example[:-2] + ("00" if example[-2:] != "00" else "01")
r = meter(run([(100, HELLO), ("rs485", broken), (150, None), (200, ask(1))]), 1)
check("a damaged answer is not used", r and r[0] == {"v": 1, "t": "meter", "n": 1, "live": 0}, r)
r = meter(run([(100, HELLO), ("rs485", answer(2, 2200, 1, 1, 1, 500, 100)), (150, None), (200, ask(1))]), 1)
check("an answer from the other address is not taken for meter 1", r and r[0]["live"] == 0, r)

both = [(100, HELLO), ("rs485", example), (150, None), (600, None), ("rs485", answer(2, 2310, 4200, 9500, 1234, 500, 99)), (650, None)]
out = run(both + [(700, ask(2)), (710, ask(1))])
r = meter(out, 2)
check("then meter 2 is asked, and each keeps its own readings",
      bus(out)[1:2] == [modbus("02040000000A")] and r and r[0]["ma"] == 4200 and meter(out, 1)[0]["ma"] == 1000, (bus(out), tx(out)))
quiet = [(ms, None) for ms in range(200, 3600, 100)]
out = run([(100, HELLO), ("rs485", example), (150, None)] + [q for q in quiet if q[0] <= 2500] + [(2550, ask(1))]
          + [q for q in quiet if q[0] > 2600] + [(3600, ask(1))])
r = meter(out, 1)
check("a silent meter stays live over two missed polls, not over three", [x["live"] for x in r] == [1, 0], r)

def addr_cmd(i, a): return frame('{"v":1,"id":%d,"t":"cmd","op":"meteraddr","addr":%d}' % (i, a))
out = run([(100, HELLO), ("rs485", example), (150, None), (200, addr_cmd(20, 2)), (600, None), (1100, None)])
r = [x for x in tx(out) if x.get("id") == 20]
check("meteraddr 2 writes register 2 through the general address F8",
      r and r[0]["t"] == "ack" and bus(out)[1] == modbus("F80600020002") and bus(out)[2].startswith("0"), (r, bus(out)))
r = [x for x in tx(run(both + [(700, addr_cmd(21, 2))])) if x.get("id") == 21]
check("meteraddr is refused while both meters answer", r and r[0]["t"] == "nack" and r[0]["err"] == "two_meters", r)
r = [x for x in tx(run([(100, HELLO), (200, addr_cmd(22, 3))])) if x.get("id") == 22]
check("meteraddr 3 -> nack args", r and r[0]["err"] == "args", r)
check("meter 3 -> nack args", tx(run([(100, HELLO), (200, ask(3))]))[-1].get("err") == "args")

binpath.unlink()
print("\n%s" % ("ALL PASSED" if not fails else "%d FAILED" % fails))
sys.exit(1 if fails else 0)
