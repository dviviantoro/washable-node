#!/usr/bin/env python3
"""Generates the Nirmala brand assets used by the kiosk firmware: esp32-kiosk/src/brand.c (+ brand.h).

  brand_mark_l                  logo mark (bloom), 8-bit alpha, home screen size; brand_mark_xl / brand_drop_xl: larger copies the animation scales down
  brand_mark_s                  the mark at header size
  brand_word_s                  the "nirmala" wordmark at header size
  brand_wm_*                    wordmark centre lines (x16 integer logo units) so the home screen can "write" it on

Geometry is traced from the Nirmala logo (see the design file nirmala-kiosk-home.html). Run: python3 tools/brand/gen_brand.py
"""
import math, os, sys
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "esp32-kiosk", "src")
SS = 4   # supersampling

# ---- logo mark -----------------------------------------------------------------------------------------------
CX, TOP, R, CY = 52.02, 25.42, 23.53, 68.04
FOOT = CY + R

def bez(p0, p1, p2, p3, n=48):
    out = []
    for i in range(1, n + 1):
        t = i / n; u = 1 - t
        out.append((u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0],
                    u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]))
    return out

def drop_poly():
    k = 0.5523 * R
    pts = [(CX, TOP)]
    pts += bez((CX, TOP), (CX + 7.94, TOP + 8.99), (CX + R, CY - 13.64), (CX + R, CY))
    pts += bez((CX + R, CY), (CX + R, CY + k), (CX + k, CY + R), (CX, CY + R))
    pts += bez((CX, CY + R), (CX - k, CY + R), (CX - R, CY + k), (CX - R, CY))
    pts += bez((CX - R, CY), (CX - R, CY - 13.64), (CX - 7.94, TOP + 8.99), (CX, TOP))
    return pts

def bloom_poly():
    bot, notch = 81.49, 68.63
    L = lambda dx, py: (CX + dx, py)
    pts = [L(-18.33, 66.53)]
    pts += bez(L(-18.33, 66.53), L(-12.2, 66.68), L(-9.43, 67.62), L(-5.36, notch))
    pts += bez(L(-5.36, notch), L(-5.36, 63.15), L(-3.45, 58.49), L(0, 54.87))
    pts += bez(L(0, 54.87), L(3.45, 58.49), L(5.36, 63.15), L(5.36, notch))
    pts += bez(L(5.36, notch), L(9.43, 67.62), L(12.2, 66.68), L(18.33, 66.53))
    pts += bez(L(18.33, 66.53), L(17.39, 75.84), L(8.9, bot), L(0, bot))
    pts += bez(L(0, bot), L(-8.9, bot), L(-17.39, 75.84), L(-18.33, 66.53))
    return pts

def raster_mark(scale, bloom):
    w = int(math.ceil(2 * R * scale)) + 2
    h = int(math.ceil((FOOT - TOP) * scale)) + 2
    img = Image.new("L", (w * SS, h * SS), 0)
    d = ImageDraw.Draw(img)
    tx = lambda p: (((p[0] - (CX - R)) * scale + 1) * SS, ((p[1] - TOP) * scale + 1) * SS)
    d.polygon([tx(p) for p in drop_poly()], fill=255)
    if bloom:
        d.polygon([tx(p) for p in bloom_poly()], fill=0)          # the bloom is a cut-out of the drop
    return img.resize((w, h), Image.LANCZOS)

# ---- wordmark ------------------------------------------------------------------------------------------------
WTOP, WBASE = 50.7, 81.15

def flatten(cmds):
    lines, line, x, y = [], None, 0.0, 0.0
    for c in cmds:
        if c[0] == "M":
            line = [(c[1], c[2])]; lines.append(line); x, y = c[1], c[2]
        elif c[0] == "L":
            line.append((c[1], c[2])); x, y = c[1], c[2]
        else:
            _, a, b, d, e, f, g = c
            for i in range(1, 25):
                t = i / 24; u = 1 - t
                line.append((u**3 * x + 3 * u * u * t * a + 3 * u * t * t * d + t**3 * f, u**3 * y + 3 * u * u * t * b + 3 * u * t * t * e + t**3 * g))
            x, y = f, g
    return lines

def stem(x, y0=WTOP): return [("M", x, y0), ("L", x, WBASE)]

def bowl(cx, sx):
    r, cy, ry = 14.82, (WTOP + WBASE) / 2, (WBASE - WTOP) / 2
    kx, ky = r * .5523, ry * .5523
    return [("M", cx + r, cy), ("C", cx + r, cy - ky, cx + kx, cy - ry, cx, cy - ry), ("C", cx - kx, cy - ry, cx - r, cy - ky, cx - r, cy),
            ("C", cx - r, cy + ky, cx - kx, cy + ry, cx, cy + ry), ("C", cx + kx, cy + ry, cx + r, cy + ky, cx + r, cy)] + stem(sx)

T = WTOP
LETTERS = [
    stem(103.61) + [("M", 103.61, 64.49), ("C", 103.13, 53.93, 112.3, T, 117.19, T), ("C", 127.7, T, 129.26, 60.56, 129.26, 62.68), ("L", 129.26, WBASE)],
    stem(143.76),
    stem(158.99) + [("M", 158.99, 59.26), ("C", 159.9, 53.9, 163.9, T, 168.6, T), ("C", 170.9, T, 172.9, 51, 174.64, 51.85)],
    stem(187.47) + [("M", 187.47, 65.76), ("C", 187.18, 53.5, 196.78, T, 199.91, T), ("C", 206.07, T, 210.37, 55.84, 210.37, 64.71), ("L", 210.37, WBASE),
                    ("M", 210.37, 65.33), ("C", 210.15, 57.21, 216.86, T, 222.69, T), ("C", 228.82, T, 233.27, 54.86, 233.27, 64.64), ("L", 233.27, WBASE)],
    bowl(260.39, 275.69),
    [("M", 289, 34.92), ("L", 289, 72.48), ("C", 289, 78.72, 292.35, WBASE, 297.03, WBASE)],
    bowl(321.7, 336.94),
]
LETTERS = [flatten(l) for l in LETTERS]
STROKE = 6.0
WX0 = min(p[0] for l in LETTERS for ln in l for p in ln) - STROKE
WX1 = max(p[0] for l in LETTERS for ln in l for p in ln) + STROKE
WY0 = min(p[1] for l in LETTERS for ln in l for p in ln) - STROKE
WY1 = max(p[1] for l in LETTERS for ln in l for p in ln) + STROKE

def raster_word(scale):
    w, h = int(math.ceil((WX1 - WX0) * scale)), int(math.ceil((WY1 - WY0) * scale))
    img = Image.new("L", (w * SS, h * SS), 0); d = ImageDraw.Draw(img)
    sw = STROKE * scale * SS
    tx = lambda p: ((p[0] - WX0) * scale * SS, (p[1] - WY0) * scale * SS)
    for letter in LETTERS:
        for ln in letter:
            pts = [tx(p) for p in ln]
            d.line(pts, fill=255, width=int(round(sw)), joint="curve")
            for (x, y) in (pts[0], pts[-1]):
                d.ellipse([x - sw / 2, y - sw / 2, x + sw / 2, y + sw / 2], fill=255)
    dx, dy = tx((143.76, 35.64)); rr = 3.8 * scale * SS      # the dot of the i
    d.ellipse([dx - rr, dy - rr, dx + rr, dy + rr], fill=255)
    return img.resize((w, h), Image.LANCZOS)

# ---- C output --------------------------------------------------------------------------------------------------
def carray(name, img):
    data = list(img.tobytes())
    rows = [", ".join("0x%02x" % b for b in data[i:i + 24]) for i in range(0, len(data), 24)]
    return ("static const uint8_t %s_map[] = {\n  %s\n};\n" % (name, ",\n  ".join(rows)) +
            "const lv_img_dsc_t %s = { .header = { .cf = LV_IMG_CF_ALPHA_8BIT, .always_zero = 0, .reserved = 0, .w = %d, .h = %d }, .data_size = %d, .data = %s_map };\n"
            % (name, img.width, img.height, len(data), name))

def main():
    mark_l = raster_mark(1.63, True); mark_s = raster_mark(30 / (FOOT - TOP), True)
    mark_xl = raster_mark(2.1, True); drop_xl = raster_mark(2.1, False)      # extra large copies: LVGL 8.3 clips images scaled UP to their original size, so animated sizes are scaled DOWN from these
    word_s = raster_word(0.36)
    pts, lines, firsts = [], [], []
    for letter in LETTERS:
        firsts.append(len(lines))
        for ln in letter:
            lines.append((len(pts) // 2, len(ln)))
            for (x, y) in ln: pts += [int(round(x * 16)), int(round(y * 16))]
    firsts.append(len(lines))
    c = ['// Generated by tools/brand/gen_brand.py from the Nirmala logo. Do not edit by hand.', '#include "lvgl.h"', '']
    for n, im in (("brand_mark_l", mark_l), ("brand_mark_xl", mark_xl), ("brand_drop_xl", drop_xl), ("brand_mark_s", mark_s), ("brand_word_s", word_s)): c.append(carray(n, im))
    c.append("const int16_t brand_wm_pts[] = {\n  " + ",\n  ".join(", ".join(str(v) for v in pts[i:i + 16]) for i in range(0, len(pts), 16)) + "\n};")
    c.append("const uint16_t brand_wm_line[] = { " + ", ".join("%d, %d" % l for l in lines) + " };")
    c.append("const uint8_t brand_wm_first[] = { " + ", ".join(str(f) for f in firsts) + " };")
    open(os.path.join(OUT, "brand.c"), "w").write("\n".join(c) + "\n")
    h = ['// Generated by tools/brand/gen_brand.py. Nirmala logo assets (8-bit alpha images, recolour with img_recolor) and the wordmark centre lines.',
         '#pragma once', '#include "lvgl.h"', '#ifdef __cplusplus', 'extern "C" {', '#endif',
         'extern const lv_img_dsc_t brand_mark_l, brand_mark_xl, brand_drop_xl, brand_mark_s, brand_word_s;',
         '// wordmark: points are x16 logo units (x, y pairs); brand_wm_line = {first point, count} per polyline; brand_wm_first = first polyline of each letter (+ end)',
         'extern const int16_t brand_wm_pts[]; extern const uint16_t brand_wm_line[]; extern const uint8_t brand_wm_first[];',
         '#define BRAND_WM_LETTERS %d' % len(LETTERS), '#define BRAND_WM_LINES %d' % len(lines), '#define BRAND_WM_PTS %d' % (len(pts) // 2),
         '#ifdef __cplusplus', '}', '#endif']
    open(os.path.join(OUT, "brand.h"), "w").write("\n".join(h) + "\n")
    print("mark_l %dx%d  mark_xl %dx%d  mark_s %dx%d  word_s %dx%d  wm pts %d lines %d" % (mark_l.width, mark_l.height, mark_xl.width, mark_xl.height,
          mark_s.width, mark_s.height, word_s.width, word_s.height, len(pts) // 2, len(lines)))
    if len(sys.argv) > 1:   # preview sheet
        sheet = Image.new("RGB", (400, 320), (10, 46, 62))
        for im, xy, col in ((mark_l, (20, 20), (92, 224, 212)), (drop_xl, (130, 20), (92, 224, 212)), (mark_s, (230, 20), (92, 224, 212)), (word_s, (20, 160), (255, 255, 255))):
            sheet.paste(Image.new("RGB", im.size, col), xy, im)
        sheet.save(sys.argv[1])

if __name__ == "__main__":
    main()
