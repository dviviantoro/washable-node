#!/usr/bin/env python3
"""Generates docs/img/promini-board-pinout.svg and docs/img/wiring.svg (schematic drawings, stdlib only).
Run from the repo root: python3 tools/diagrams/gen_diagrams.py"""
import pathlib
OUT = pathlib.Path(__file__).resolve().parents[2] / "docs" / "img"
OUT.mkdir(parents=True, exist_ok=True)

BG, INK, MUTE = "#0F2B50", "#EAF4FF", "#8FA6C4"
BLUE, ORANGE, TEAL, MINT, RED, GREY, PUR = "#3FA9F5", "#FF9F43", "#00B4C5", "#4ADE9A", "#FF6B6B", "#5C7090", "#B07CFF"
ST = f"font-family:Helvetica,Arial,sans-serif;fill:{INK}"

def head(w, h):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'<rect width="{w}" height="{h}" rx="14" fill="{BG}"/>'
            f'<style>text{{{ST};font-size:13px}} .t{{font-size:20px;font-weight:700}} .s{{font-size:11px;fill:{MUTE}}} .b{{font-weight:700}} .m{{font-family:Menlo,Consolas,monospace}}</style>')

def txt(x, y, s, cls="", anchor="start", fill=None):
    s = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    f = f' style="fill:{fill}"' if fill else ""
    return f'<text x="{x}" y="{y}" class="{cls}" text-anchor="{anchor}"{f}>{s}</text>'

def box(x, y, w, h, fill, stroke=None, r=10):
    st = f' stroke="{stroke}" stroke-width="2"' if stroke else ""
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"{st}/>'

def line(x1, y1, x2, y2, col, w=3, dash=""):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return f'<path d="M{x1} {y1} L{x2} {y2}" stroke="{col}" stroke-width="{w}" fill="none" stroke-linecap="round"{d}/>'

def wire(pts, col, w=3):
    return f'<path d="M{" L".join(f"{x} {y}" for x, y in pts)}" stroke="{col}" stroke-width="{w}" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'

# ------------------------------------------------------------------ Arduino Pro Mini pinout
def promini():
    W, H = 760, 680
    s = [head(W, H)]
    s.append(txt(W / 2, 34, "Arduino Pro Mini - pins used by washable", "t", "middle"))
    s.append(txt(W / 2, 54, "schematic, top view (ATmega328P). Pin order differs between clones: check the silkscreen of your board before wiring.", "s", "middle"))
    bx, by, bw, bh = 290, 150, 180, 470
    s.append(box(bx, by, bw, bh, "#0B1A33", "#2B73B0", 14))
    # FTDI programming header on top
    s.append(box(bx + 10, by - 38, bw - 20, 36, "#16315C", "#3F6AA8", 6))
    for i, n in enumerate(["DTR", "RXI", "TXO", "VCC", "GND", "GND"]):
        x = bx + 28 + i * 25
        s.append(f'<circle cx="{x}" cy="{by - 20}" r="4.5" fill="#E8C468"/>')
        s.append(txt(x, by - 44, n, "s", "middle"))
    s.append(txt(bx + bw / 2, by - 62, "FTDI header: USB-serial adapter (upload)", "s", "middle", PUR))
    # chip + button
    s.append(box(bx + 62, by + 150, 56, 70, "#222B3F", "#566", 4))
    s.append(txt(bx + 90, by + 190, "ATmega", "s", "middle"))
    s.append(txt(bx + 90, by + 204, "328P", "s", "middle"))
    s.append(box(bx + 68, by + 250, 44, 30, "#222B3F", "#566", 6)); s.append(txt(bx + 90, by + 269, "RESET", "s", "middle"))
    s.append(f'<circle cx="{bx + 120}" cy="{by + 124}" r="6" fill="{BLUE}"/>')
    s.append(txt(bx + 90, by + 120, "LED", "s", "end")); s.append(txt(bx + 90, by + 132, "D13", "s", "end"))
    left = [("TXO", "D1 (TX) -> ESP32 GPIO3 (RX)", TEAL), ("RXI", "D0 (RX) <- ESP32 GPIO1 (TX)", TEAL), ("RST", "reset", GREY), ("GND", "GND (common: ESP32, relay board, RS485)", "#999"),
            ("D2", "", GREY), ("D3", "", GREY), ("D4", "", GREY), ("D5", "", GREY),
            ("D6", "relay 4 (dry)", ORANGE), ("D7", "relay 3 (dry)", ORANGE), ("D8", "RS485 receive", MINT), ("D9", "RS485 send", MINT)]
    right = [("RAW", "5 V in (shared with ESP32 VIN)", RED), ("GND", "GND", "#999"), ("RST", "reset", GREY), ("VCC", "VCC out (RS485 module)", RED),
             ("A3", "", GREY), ("A2", "", GREY), ("A1", "relay 2 (wash)", BLUE), ("A0", "relay 1 (wash)", BLUE),
             ("D13", "on-board LED (free)", GREY), ("D12", "", GREY), ("D11", "", GREY), ("D10", "", GREY)]
    for i, (n, d, c) in enumerate(left):
        y = by + 34 + i * 36
        s.append(f'<circle cx="{bx}" cy="{y}" r="7" fill="{c}"/>')
        s.append(txt(bx + 16, y + 4, n, "b"))
        if d: s.append(txt(bx - 16, y + 4, d, "", "end", c if c != GREY else MUTE))
    for i, (n, d, c) in enumerate(right):
        y = by + 34 + i * 36
        s.append(f'<circle cx="{bx + bw}" cy="{y}" r="7" fill="{c}"/>')
        s.append(txt(bx + bw - 16, y + 4, n, "b", "end"))
        if d: s.append(txt(bx + bw + 16, y + 4, d, "", "start", c if c != GREY else MUTE))
    ly = H - 24
    for i, (c, t) in enumerate([(BLUE, "wash relays 1-2"), (ORANGE, "dry relays 3-4"), (TEAL, "link to ESP32"), (MINT, "RS485 meters"), (RED, "power"), (PUR, "programming")]):
        x = 40 + i * 120
        s.append(f'<circle cx="{x}" cy="{ly}" r="6" fill="{c}"/>'); s.append(txt(x + 12, ly + 4, t, "s"))
    s.append("</svg>")
    return "".join(s)

# ------------------------------------------------------------------ system wiring
def wiring():
    W, H = 1100, 816
    s = [head(W, H)]
    s.append(txt(W / 2, 34, "washable - system wiring", "t", "middle"))
    s.append(txt(W / 2, 54, "serial between the boards, one common ground, one shared 5 V supply", "s", "middle"))
    # ESP32
    ex, ey, ew, eh = 40, 110, 260, 330
    s.append(box(ex, ey, ew, eh, "#10244A", "#3F6AA8"))
    s.append(txt(ex + ew / 2, ey + 28, "ESP32-3248S035", "b", "middle"))
    s.append(txt(ex + ew / 2, ey + 46, "kiosk (3.5\" touch, RGB LED)", "s", "middle"))
    s.append(box(ex + 20, ey + 70, ew - 40, 150, "#0B1A33", "#2B73B0", 8))
    s.append(txt(ex + ew / 2, ey + 92, "P1 connector (4P 1.25 mm)", "s", "middle"))
    p1 = [("VIN", "5 V in", RED), ("IO1 / TX0", "UART0 TX", TEAL), ("IO3 / RX0", "UART0 RX", TEAL), ("GND", "ground", "#999")]
    for i, (n, d, c) in enumerate(p1):
        y = ey + 116 + i * 28
        s.append(f'<circle cx="{ex + 260 - 20}" cy="{y}" r="7" fill="{c}"/>')
        s.append(txt(ex + 36, y + 4, n, "b")); s.append(txt(ex + 130, y + 4, d, "s"))
    s.append(txt(ex + ew / 2, ey + 250, "P1 pin order differs between board", "s", "middle"))
    s.append(txt(ex + ew / 2, ey + 264, "revisions: follow the silkscreen labels.", "s", "middle"))
    s.append(txt(ex + ew / 2, ey + 296, "Micro-USB / USB-C: power + flashing", "s", "middle"))
    s.append(txt(ex + ew / 2, ey + 312, "(same UART0 as the P1 serial pins)", "s", "middle"))
    # Arduino Pro Mini
    sx, sy, sw, sh = 440, 110, 220, 330
    s.append(box(sx, sy, sw, sh, "#10244A", "#3F6AA8"))
    s.append(txt(sx + sw / 2, sy + 28, "Arduino Pro Mini", "b", "middle"))
    s.append(txt(sx + sw / 2, sy + 46, "relay controller", "s", "middle"))
    sp = [("D0 (RXI)", TEAL), ("D1 (TXO)", TEAL), ("GND", "#999"), ("RAW", RED)]
    for i, (n, c) in enumerate(sp):
        y = sy + 116 + i * 28
        s.append(f'<circle cx="{sx}" cy="{y}" r="7" fill="{c}"/>'); s.append(txt(sx + 16, y + 4, n, "b"))
    rp = [("A0", BLUE), ("A1", BLUE), ("D7", ORANGE), ("D6", ORANGE)]
    for i, (n, c) in enumerate(rp):
        y = sy + 90 + i * 52
        s.append(f'<circle cx="{sx + sw}" cy="{y}" r="7" fill="{c}"/>'); s.append(txt(sx + sw - 16, y + 4, n + "  relay " + str(i + 1), "b", "end"))
    bottom = [("VCC", RED), ("GND", "#999"), ("D8", MINT), ("D9", MINT)]
    for i, (n, c) in enumerate(bottom):
        x = sx + 35 + i * 50
        s.append(f'<circle cx="{x}" cy="{sy + sh}" r="7" fill="{c}"/>'); s.append(txt(x, sy + sh - 14, n, "b", "middle"))
    s.append(txt(sx + sw / 2, sy + 290, "FTDI header: upload", "s", "middle", PUR))
    # relay board
    rx, ry, rw, rh = 800, 110, 260, 330
    s.append(box(rx, ry, rw, rh, "#10244A", "#3F6AA8"))
    s.append(txt(rx + rw / 2, ry + 28, "4-channel relay board", "b", "middle"))
    s.append(txt(rx + rw / 2, ry + 46, "a HIGH input closes the relay", "s", "middle"))
    for i in range(4):
        y = ry + 90 + i * 52
        c = BLUE if i < 2 else ORANGE
        s.append(f'<circle cx="{rx}" cy="{y}" r="7" fill="{c}"/>'); s.append(txt(rx + 16, y + 4, f"IN{i + 1}", "b"))
        s.append(txt(rx + rw - 16, y + 4, ("wash" if i < 2 else "dry") + " contact", "s", "end"))
    # signal wires ESP32 <-> Pro Mini
    ey1, ey2, ey3, ey4 = ey + 116, ey + 144, ey + 172, ey + 200
    s.append(wire([(ex + 240, ey2), (360, ey2), (360, sy + 116), (sx, sy + 116)], TEAL))          # TX0 -> PA3
    s.append(wire([(ex + 240, ey3), (380, ey3), (380, sy + 144), (sx, sy + 144)], TEAL))          # RX0 <- PA2
    s.append(wire([(ex + 240, ey4), (400, ey4), (400, sy + 172), (sx, sy + 172)], "#999"))        # GND
    s.append(wire([(ex + 240, ey1), (320, ey1), (320, ey1 - 28), (420, ey1 - 28), (420, sy + 200), (sx, sy + 200)], RED))   # 5V, routed clear of D0
    s.append(txt(350, ey2 - 6, "TX0 -> D0", "s", "end", TEAL)); s.append(txt(350, ey3 + 16, "RX0 <- D1", "s", "end", TEAL))
    # relay wires
    for i in range(4):
        y = sy + 90 + i * 52
        s.append(wire([(sx + sw, y), (rx, y)], BLUE if i < 2 else ORANGE, 2))
    # RS485 module and the two meters
    mx, my, mw, mh = 440, 500, 220, 110
    for i, c in enumerate([RED, "#999", MINT, MINT]):
        x = sx + 35 + i * 50
        s.append(wire([(x, sy + sh), (x, my)], c, 2))
        s.append(f'<circle cx="{x}" cy="{my}" r="6" fill="{c}"/>')
    s.append(box(mx, my, mw, mh, "#10244A", "#3F6AA8"))
    s.append(txt(mx + mw / 2, my + 44, "RS485 module", "b", "middle"))
    s.append(txt(mx + mw / 2, my + 62, "switches direction by itself", "s", "middle"))
    s.append(txt(mx + mw / 2, my + 78, "powered from VCC", "s", "middle"))
    s.append(txt(mx + mw - 12, my + 99, "A   B", "b", "end"))
    for k, (name, addr, c) in enumerate([("washer", 1, BLUE), ("dryer", 2, ORANGE)]):
        y = 478 + k * 82
        s.append(box(800, y, 260, 66, "#10244A", "#3F6AA8"))
        s.append(txt(930, y + 27, f"PZEM-014 / 016 - {name}", "b", "middle", c))
        s.append(txt(930, y + 47, f"Modbus address {addr}, mains on its L/N", "s", "middle"))
        s.append(wire([(mx + mw, 560), (730, 560), (730, y + 33), (800, y + 33)], MINT))
    s.append(txt(742, 556, "A, B", "s", "start", MINT))
    # power rail
    s.append(box(40, 660, 1020, 132, "#0B1A33", "#2B73B0"))
    s.append(txt(60, 686, "Power and safety", "b"))
    notes = ["5 V supply (>= 2 A): ESP32 VIN, Pro Mini RAW and relay board VCC share it; all grounds connected.",
             "Mains wiring (relay contacts, meters) is work for a qualified person: fuses, and a hardware emergency stop that does not rely on software.",
             "Power the RS485 module from the Pro Mini's VCC. Each meter powers its own RS485 side: leave its 5 V pin open.",
             "A 5 V Pro Mini needs a divider on D1 (TXO): 1 kOhm to the ESP32's RX0, 2 kOhm from RX0 to GND. The ESP32 cannot take 5 V.",
             "Wire a meter's L/N before the relay, so it stays powered and keeps answering while the relay is open.",
             "Unplug the ESP32 TX wire while uploading to the Pro Mini over FTDI, and the Pro Mini TX wire while flashing the ESP32 over USB (shared UART)."]
    for i, n in enumerate(notes):
        s.append(txt(60, 706 + i * 15, n, "s"))
    s.append("</svg>")
    return "".join(s)

(OUT / "promini-board-pinout.svg").write_text(promini())
(OUT / "wiring.svg").write_text(wiring())
print("wrote", OUT)
