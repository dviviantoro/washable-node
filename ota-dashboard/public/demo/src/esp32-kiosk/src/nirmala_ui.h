// Nirmala look: the animated first page and the aqua "flood" page transition.
// Included once by main.cpp (single translation unit; uses its helpers and state). Ported from the design file nirmala-kiosk-home.html.
//
//  Home page: one object draws everything (water, the drop that falls and blooms into the logo, "nirmala" written on, the Cuci > Bayar > Beres
//  steps, the start button). After the 3 s opening the steps loop (Cuci, Kering, Bayar, Beres, 1.25 s each). With no touch for 5 s the page
//  fades out and the opening plays again. Touching the screen (not the gear) starts.
//  Transition (every page change): aqua water floods out from the finger, the new page is built while it covers the screen, then the water drains.
#pragma once

// ------------------------------------------------------------------ easing
static inline float nClamp(float v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
static inline float nSeg(float t, float a, float b) { return nClamp((t - a) / (b - a)); }
static inline float nMix(float a, float b, float p) { return a + (b - a) * p; }
static inline float nInQuad(float p) { return p * p; }
static inline float nOutCubic(float p) { float q = 1 - p; return 1 - q * q * q; }
static inline float nInOutCubic(float p) { if (p < .5f) return 4 * p * p * p; float q = -2 * p + 2; return 1 - q * q * q / 2; }
static inline float nOutBack(float p) { const float c = 1.70158f; float q = p - 1; return 1 + (c + 1) * q * q * q + c * q * q; }
#define N_TAU 6.2831853f

// palette of the design (the C_* macros of main.cpp are the same colours)
#define HC_NAVY  0x0A2E3E
#define HC_AQUA  0x5CE0D4
#define HC_WHITE 0xFFFFFF
#define HC_DEEP  0x0F4659
#define HC_MID   0x17697A
#define HC_MUTED 0xB5D3DA
#define HC_WARM  0xFFC857
#define HC_RING  0x2A6272
#define HC_OK    0x3BDB7F
#define HC_OFF   0xFF6B6B

// ------------------------------------------------------------------ drawing primitives (all coordinates are screen pixels)
static lv_draw_ctx_t *hc = NULL;
static inline int ri(float v) { return (int)floorf(v + 0.5f); }

static void hRect(float x1, float y1, float x2, float y2, uint32_t col, int opa, int radius = 0) {
  if (opa <= 0) return;
  lv_draw_rect_dsc_t d; lv_draw_rect_dsc_init(&d);
  d.bg_color = lv_color_hex(col); d.bg_opa = (lv_opa_t)(opa > 255 ? 255 : opa); d.radius = radius; d.border_width = 0;
  lv_area_t a = { (lv_coord_t)ri(x1), (lv_coord_t)ri(y1), (lv_coord_t)(ri(x2) - 1), (lv_coord_t)(ri(y2) - 1) };
  if (a.x2 < a.x1 || a.y2 < a.y1) return;
  lv_draw_rect(hc, &d, &a);
}
static void hDisc(float cx, float cy, float rx, float ry, uint32_t col, int opa) { hRect(cx - rx, cy - ry, cx + rx, cy + ry, col, opa, LV_RADIUS_CIRCLE); }
static void hOutline(float x1, float y1, float x2, float y2, int radius, int w, uint32_t col, int opa) {   // rectangle (or circle) outline
  if (opa <= 0) return;
  lv_draw_rect_dsc_t d; lv_draw_rect_dsc_init(&d);
  d.bg_opa = LV_OPA_TRANSP; d.border_width = w < 1 ? 1 : w; d.border_color = lv_color_hex(col); d.border_opa = (lv_opa_t)(opa > 255 ? 255 : opa); d.radius = radius;
  lv_area_t a = { (lv_coord_t)ri(x1), (lv_coord_t)ri(y1), (lv_coord_t)(ri(x2) - 1), (lv_coord_t)(ri(y2) - 1) };
  if (a.x2 <= a.x1 || a.y2 <= a.y1) return;
  lv_draw_rect(hc, &d, &a);
}
static void hRing(float cx, float cy, float rx, float ry, float w, uint32_t col, int opa) { hOutline(cx - rx, cy - ry, cx + rx, cy + ry, LV_RADIUS_CIRCLE, ri(w), col, opa); }
static void hLine(float x1, float y1, float x2, float y2, float w, uint32_t col, int opa) {
  if (opa <= 0) return;
  lv_draw_line_dsc_t d; lv_draw_line_dsc_init(&d);
  d.color = lv_color_hex(col); d.opa = (lv_opa_t)(opa > 255 ? 255 : opa); d.width = w < 1 ? 1 : ri(w); d.round_start = d.round_end = 1;
  lv_point_t p1 = { (lv_coord_t)ri(x1), (lv_coord_t)ri(y1) }, p2 = { (lv_coord_t)ri(x2), (lv_coord_t)ri(y2) };
  lv_draw_line(hc, &d, &p1, &p2);
}
static void hText(const char *s, float cx, float cy, const lv_font_t *f, uint32_t col, int opa) {
  if (opa <= 0 || !s || !s[0]) return;
  lv_draw_label_dsc_t d; lv_draw_label_dsc_init(&d);
  d.font = f; d.color = lv_color_hex(col); d.opa = (lv_opa_t)(opa > 255 ? 255 : opa);
  lv_point_t sz; lv_txt_get_size(&sz, s, f, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  lv_area_t a = { (lv_coord_t)ri(cx - sz.x / 2.0f), (lv_coord_t)ri(cy - sz.y / 2.0f), 0, 0 };
  a.x2 = a.x1 + sz.x; a.y2 = a.y1 + sz.y;
  lv_draw_label(hc, &d, &a, s, NULL);
}
// 8-bit alpha bitmap blitted straight to the draw context (no image cache, no transform): LVGL 8.3 cannot scale alpha-only images.
// Its top-left corner is at (x1, y1); `col` is the ink colour.
static void hA8(const uint8_t *buf, int w, int h, int x1, int y1, uint32_t col, int opa) {
  if (opa <= 0) return;
  lv_draw_img_dsc_t d; lv_draw_img_dsc_init(&d);
  d.recolor = lv_color_hex(col); d.recolor_opa = LV_OPA_COVER; d.opa = (lv_opa_t)(opa > 255 ? 255 : opa);
  lv_area_t a = { (lv_coord_t)x1, (lv_coord_t)y1, (lv_coord_t)(x1 + w - 1), (lv_coord_t)(y1 + h - 1) };
  lv_area_t vis;
  if (!_lv_area_intersect(&vis, &a, hc->clip_area)) return;
  hc->draw_img_decoded(hc, &d, &a, buf, LV_IMG_CF_ALPHA_8BIT);
}
static inline void hImg(const lv_img_dsc_t *img, float cx, float footY, uint32_t col, int opa) {      // native size, bottom centre at (cx, footY)
  hA8(img->data, img->header.w, img->header.h, ri(cx - img->header.w / 2.0f), ri(footY) - img->header.h + 1, col, opa);
}

// box-filter resize of an 8-bit alpha bitmap (the animated logo sizes are made on the fly from the large copy, into a small heap buffer)
struct ScSlot { uint8_t *buf; int cap, w, h; };       // one cached, already resized copy per kind (drop, mark): a redraw has many chunks but one size
static ScSlot sc[2];
static void scaleA8(const uint8_t *src, int sw, int sh, uint8_t *dst, int dw, int dh) {
  const float fx = (float)sw / dw, fy = (float)sh / dh;
  for (int y = 0; y < dh; y++) {
    const float y0 = y * fy, y1 = y0 + fy;
    const int iy0 = (int)y0; int iy1 = (int)ceilf(y1); if (iy1 > sh) iy1 = sh;
    for (int x = 0; x < dw; x++) {
      const float x0 = x * fx, x1 = x0 + fx;
      const int ix0 = (int)x0; int ix1 = (int)ceilf(x1); if (ix1 > sw) ix1 = sw;
      float acc = 0, ws = 0;
      for (int sy = iy0; sy < iy1; sy++) {
        const float wy = fminf(sy + 1.0f, y1) - fmaxf((float)sy, y0);
        for (int sx = ix0; sx < ix1; sx++) { const float w = wy * (fminf(sx + 1.0f, x1) - fmaxf((float)sx, x0)); acc += src[sy * sw + sx] * w; ws += w; }
      }
      dst[y * dw + x] = ws > 0 ? (uint8_t)(acc / ws + 0.5f) : 0;
    }
  }
}
static void scFree() { for (int i = 0; i < 2; i++) { if (sc[i].buf) lv_mem_free(sc[i].buf); sc[i] = ScSlot(); } }

// the logo mark (bloom=true) or the plain drop, `z` times the home-screen size (brand_mark_l), bottom centre at (cx, footY)
static void hBrand(bool bloom, float cx, float footY, float z, uint32_t col, int opa) {
  if (opa <= 0) return;
  if (bloom && fabsf(z - 1) < 0.012f) { hImg(&brand_mark_l, cx, footY, col, opa); return; }   // resting size: the stored bitmap
  const lv_img_dsc_t *x = bloom ? &brand_mark_xl : &brand_drop_xl;
  float k = z * brand_mark_l.header.h / x->header.h;
  if (k > 1) k = 1;
  int dw = ri(x->header.w * k), dh = ri(x->header.h * k);
  if (dw < 4 || dh < 4) return;
  ScSlot &s = sc[bloom ? 1 : 0];
  if (!s.buf) { s.cap = x->header.w * x->header.h; s.buf = (uint8_t *)lv_mem_alloc(s.cap); s.w = s.h = 0; }
  if (!s.buf || dw * dh > s.cap) return;
  if (s.w != dw || s.h != dh) { scaleA8(x->data, x->header.w, x->header.h, s.buf, dw, dh); s.w = dw; s.h = dh; }
  hA8(s.buf, dw, dh, ri(cx - dw / 2.0f), ri(footY) - dh + 1, col, opa);
}

// ------------------------------------------------------------------ home page state
static lv_obj_t *homeObj = NULL;
static lv_timer_t *homeTimer = NULL;
static bool homeOnline = false, homePressed = false, homeChips = false;
static uint32_t homeBegin = 0, homeNow = 0, homeQuietFrom = 0;
static float homeDim = 0;
static int homeBobY = 0;
#define H_INTRO   3.0f
#define H_BEAT    1.25f
#define H_REPLAY  5.0f          // seconds without a touch before the opening replays

static void homeRestart() { homeBegin = millis(); homeNow = homeBegin; homeQuietFrom = homeBegin; homeDim = 0; }

// wordmark centre lines: x16 logo units -> screen (design transform: scale .74, logo (220.3, 58) at screen (160, 190))
static inline float wmX(int16_t v) { return 160 + (v / 16.0f - 220.3f) * 0.74f; }
static inline float wmY(int16_t v, float dy) { return 190 + (v / 16.0f - 58.0f + dy) * 0.74f; }

static inline bool hVis(float y1, float y2) { return hc->clip_area->y2 >= y1 && hc->clip_area->y1 <= y2; }   // does the current redraw chunk touch these rows?

static void homeWater(float t) {
  if (!hVis(370, SCREEN_H)) return;
  const float rise = nOutCubic(nSeg(t, .6f, 1.7f));
  if (rise <= 0) return;
  const float drop = (1 - rise) * 70;
  struct W { float base, amp, len, speed; uint32_t col; };
  const W waves[2] = { { 443, 5, 190, N_TAU / 6, HC_DEEP }, { 458, 4, 140, -N_TAU / 4, HC_MID } };
  for (int w = 0; w < 2; w++)
    for (int x = 0; x < SCREEN_W; x += 4) {
      float y = waves[w].base + drop + sinf((x + 2) / waves[w].len * N_TAU + t * waves[w].speed) * waves[w].amp;
      hRect(x, y, x + 4, SCREEN_H, waves[w].col, 255);
    }
  static const float B[10][5] = { {22,100,6,.00f,1}, {48,74,3,.55f,2}, {78,92,4.5f,.30f,1}, {106,60,2.5f,.80f,2}, {134,86,7,.65f,1},
                                  {188,70,3,.15f,2}, {214,104,5,.45f,1}, {244,64,2.5f,.90f,2}, {272,96,6.5f,.22f,1}, {302,80,3.5f,.72f,1} };
  for (int i = 0; i < 10; i++) {
    float k = fmodf(t * B[i][4] / 6 + B[i][3], 1.0f);
    int opa = ri(sinf(3.14159f * k) * .5f * rise * 255);
    float r = B[i][2];
    hRing(B[i][0] + sinf(N_TAU * (k + B[i][3])) * 4, 478 - B[i][1] * k, r, r, 1.2f, HC_AQUA, opa);
  }
}

static void homeRipples(float t) {
  if (t > 1.9f) return;
  for (int i = 0; i < 3; i++) {
    float a = .7f + .12f * i, p = nSeg(t, a, a + .8f);
    if (p <= 0 || p >= 1) continue;
    float rx = 16 + (130 - 22 * i) * nOutCubic(p), ry = rx * .2f;
    int opa = ri((.7f - .15f * i) * (1 - p) * 255);
    hRing(160, 154, rx, ry, 2.6f - 2.1f * p, HC_AQUA, opa);
  }
  float age = t - .7f, p = nSeg(age, 0, .55f);
  if (p > 0 && p < 1) {
    static const float V[6][3] = { {-170,-130,3}, {-120,-190,2}, {-85,-140,1.6f}, {95,-180,2.5f}, {135,-120,1.8f}, {180,-150,2.4f} };
    int opa = ri((1 - nInQuad(p)) * 255);
    for (int i = 0; i < 6; i++) hDisc(160 + V[i][0] * age, 154 - 6 + V[i][1] * age + 330 * age * age, V[i][2], V[i][2], HC_AQUA, opa);
  }
}

static void homeMark(float t) {
  if (t <= .15f || !hVis(-60, 160)) return;
  float y = 154, size = .62f, wob = 0;
  if (t < .7f) { y = nMix(-5, 154, nInQuad(nSeg(t, .15f, .7f))); }
  else if (t < .78f) { size = .62f * (1 - .06f * nSeg(t, .7f, .78f)); }
  else {
    float a = t - .78f;
    wob = expf(-6 * a) * cosf(14 * a) * (1 - nSeg(t, 1.4f, 1.65f));
    size = nMix(.62f, 1, nOutBack(nSeg(t, .78f, 1.25f)));
  }
  y += homeBobY;
  float z = size * (1 + .08f * wob);
  float bloom = nOutBack(nSeg(t, .95f, 1.4f)); if (bloom > 1) bloom = 1;
  if (bloom < 1) hBrand(false, 160, y, z, HC_AQUA, ri((1 - bloom) * 255));   // the bloom opens in the drop: cross-fade drop -> logo
  if (bloom > 0) hBrand(true, 160, y, z, HC_AQUA, ri(bloom * 255));
}

static void homeWordmark(float t) {
  if (t < 1.25f || !hVis(150, 235)) return;
  for (int L = 0; L < BRAND_WM_LETTERS; L++) {
    float a = 1.25f + .08f * L, p = nInOutCubic(nSeg(t, a, a + .42f));
    if (p <= 0) continue;
    float dy = 6 * (1 - nOutCubic(nSeg(t, a, a + .5f)));
    float total = 0;
    for (int l = brand_wm_first[L]; l < brand_wm_first[L + 1]; l++) {
      const int16_t *pt = brand_wm_pts + brand_wm_line[l * 2] * 2;
      for (int k = 1; k < brand_wm_line[l * 2 + 1]; k++) total += hypotf((pt[k * 2] - pt[k * 2 - 2]) / 16.0f, (pt[k * 2 + 1] - pt[k * 2 - 1]) / 16.0f);
    }
    float left = total * p;
    for (int l = brand_wm_first[L]; l < brand_wm_first[L + 1] && left > 0; l++) {
      const int16_t *pt = brand_wm_pts + brand_wm_line[l * 2] * 2;
      int n = brand_wm_line[l * 2 + 1];
      for (int k = 1; k < n && left > 0; k++) {
        float x0 = pt[k * 2 - 2] / 16.0f, y0 = pt[k * 2 - 1] / 16.0f, x1 = pt[k * 2] / 16.0f, y1 = pt[k * 2 + 1] / 16.0f;
        float d = hypotf(x1 - x0, y1 - y0), q = d > 0 ? fminf(1.0f, left / d) : 1;
        hLine(wmX(pt[k * 2 - 2]), wmY(pt[k * 2 - 1], dy), 160 + (nMix(x0, x1, q) - 220.3f) * 0.74f, 190 + (nMix(y0, y1, q) - 58 + dy) * 0.74f, 4.4f, HC_WHITE, 255);
        left -= d;
      }
    }
  }
  if (t > 1.85f) {   // the dot of the i lands as a droplet
    float b = nSeg(t, 2.07f, 2.27f), lift = 24 * (1 - nInQuad(nSeg(t, 1.85f, 2.07f))) + 5 * sinf(3.14159f * b);
    float squash = sinf(3.14159f * nSeg(t, 2.07f, 2.17f)), w = nSeg(t, 2.07f, 2.35f);
    uint32_t col = ((uint32_t)nMix(92, 255, w) << 16) | ((uint32_t)nMix(224, 255, w) << 8) | (uint32_t)nMix(212, 255, w);
    float cx = 160 + (143.76f - 220.3f) * 0.74f, cy = 190 + (35.64f - lift - 58) * 0.74f;
    hDisc(cx, cy, 3.8f * .74f * (1 + .35f * squash), 3.8f * .74f * (1 - .3f * squash), col, ri(nSeg(t, 1.85f, 1.92f) * 255));
  }
}

// ---- the three steps: washer / QRIS / shirt icons (and a dryer for the second beat), drawn with lines so they can animate
struct IcoCtx { float cx, cy, sx, sy, lw; uint32_t col; int opa; };
static void icLine(const IcoCtx &c, float x1, float y1, float x2, float y2) { hLine(c.cx + x1 * c.sx, c.cy + y1 * c.sy, c.cx + x2 * c.sx, c.cy + y2 * c.sy, c.lw, c.col, c.opa); }
static void icBox(const IcoCtx &c, float x1, float y1, float x2, float y2, float r) { hOutline(c.cx + x1 * c.sx, c.cy + y1 * c.sy, c.cx + x2 * c.sx, c.cy + y2 * c.sy, ri(r * c.sy), ri(c.lw), c.col, c.opa); }
static void icFill(const IcoCtx &c, float x1, float y1, float x2, float y2) { hRect(c.cx + x1 * c.sx, c.cy + y1 * c.sy, c.cx + x2 * c.sx, c.cy + y2 * c.sy, c.col, c.opa); }
static void icDot(const IcoCtx &c, float x, float y, float r) { hDisc(c.cx + x * c.sx, c.cy + y * c.sy, r * c.sx, r * c.sy, c.col, c.opa); }
static void icRing(const IcoCtx &c, float x, float y, float r) { hRing(c.cx + x * c.sx, c.cy + y * c.sy, r * c.sx, r * c.sy, c.lw, c.col, c.opa); }

static void iconWasher(const IcoCtx &c, float a) {
  icBox(c, -13, -15, 13, 15, 5); icLine(c, -13, -7, 13, -7); icDot(c, -7, -11, 1.4f); icDot(c, -2, -11, 1.4f); icRing(c, 0, 4, 7.5f);
  float ang = a * N_TAU * 1.5f, ca = cosf(ang), sa = sinf(ang), px = -6, py = 0;       // the swirl in the drum turns
  for (int i = 1; i <= 8; i++) {
    float u = i / 8.0f, v = 1 - u;
    float x = v*v*v*-6 + 3*v*v*u*-3 + 3*v*u*u*3 + u*u*u*6, y = 3*v*v*u*-4 + 3*v*u*u*4;
    icLine(c, (px * ca - py * sa) * .8f, 4 + (px * sa + py * ca) * .8f, (x * ca - y * sa) * .8f, 4 + (x * sa + y * ca) * .8f);
    px = x; py = y;
  }
}
static void iconQr(const IcoCtx &c, float a) {
  static const float Q[3][2] = { {-13,-13}, {3,-13}, {-13,3} };
  for (int i = 0; i < 3; i++) { icBox(c, Q[i][0], Q[i][1], Q[i][0] + 10, Q[i][1] + 10, 2); icFill(c, Q[i][0] + 3.5f, Q[i][1] + 3.5f, Q[i][0] + 6.5f, Q[i][1] + 6.5f); }
  static const float S[5][2] = { {3,3}, {10,3}, {6.5f,6.5f}, {3,10}, {10,10} };
  for (int i = 0; i < 5; i++) icFill(c, S[i][0], S[i][1], S[i][0] + 3.5f, S[i][1] + 3.5f);
  float k = nSeg(a, .3f, .84f);
  if (k > 0 && k < 1) { float y = -cosf(k * N_TAU) * 15; IcoCtx s = c; s.lw = 1.6f * c.sy; icLine(s, -19, y, 19, y); }
}
static void iconShirt(const IcoCtx &c, float a) {
  static const float P[10][2] = { {-6,-13}, {-15,-7}, {-11,0}, {-8,-2}, {-8,14}, {8,14}, {8,-2}, {11,0}, {15,-7}, {6,-13} };
  for (int i = 1; i < 10; i++) icLine(c, P[i - 1][0], P[i - 1][1], P[i][0], P[i][1]);
  icLine(c, 6, -13, 3, -8.5f); icLine(c, 3, -8.5f, 0, -7.5f); icLine(c, 0, -7.5f, -3, -8.5f); icLine(c, -3, -8.5f, -6, -13);   // collar
  float p = a > 0 ? nSeg(a, .08f, .4f) : 1;                                                     // the tick draws itself while the step is active
  if (p > 0) {
    float q = nSeg(p, 0, .4f), r = nSeg(p, .4f, 1);
    icLine(c, -4, 4, nMix(-4, -1, q), nMix(4, 7, q));
    if (r > 0) icLine(c, -1, 7, nMix(-1, 4.5f, r), nMix(7, 1, r));
  }
}
static void iconDryer(const IcoCtx &c, float a) {
  icBox(c, -13, -15, 13, 15, 5); icLine(c, -13, -7, 13, -7); icFill(c, 3, -12.2f, 9, -9.8f); icRing(c, 0, 4, 8.5f);
  for (int k = 0; k < 3; k++) {                                                                 // warm air rising
    float x = -3.6f + 3.6f * k, px = x + sinf(-1 * .95f + a * N_TAU * 3) * 1.3f, py = -1;
    for (int y = 0; y <= 9; y += 2) {
      float nx = x + sinf(y * .95f + a * N_TAU * 3) * 1.3f;
      if (y > 0) icLine(c, px, py, nx, (float)y);
      px = nx; py = (float)y;
    }
  }
}
static void drawIcon(int kind, const IcoCtx &c, float a) {   // kind 0 washer, 1 qr, 2 shirt, 3 dryer
  if (kind == 0) iconWasher(c, a); else if (kind == 1) iconQr(c, a); else if (kind == 2) iconShirt(c, a); else iconDryer(c, a);
}

static void homeSteps(float t) {
  if (!hVis(222, 342)) return;
  const float xs[3] = { 62, 160, 258 }, y = 258, r = 29;
  const float idle = t - H_INTRO;
  const bool running = idle >= 0;
  const int count = running ? (int)(idle / H_BEAT) : 0, beat = count % 4;
  static const int ACT[4] = { 0, 0, 1, 2 };
  const int active = running ? ACT[beat] : -1;                  // the first step takes two beats (Cuci, then Kering)
  const float a = running ? fmodf(idle, H_BEAT) / H_BEAT : 0;
  const bool flipping = running && (beat == 1 || (beat == 0 && count > 0));
  const float flip = flipping ? nSeg(a, 0, .26f) : 1;
  bool dry = running && beat > 0;
  if (flipping && flip < .5f) dry = !dry;
  for (int g = 0; g < 2; g++)                                    // dotted path between the steps
    for (int i = 0; i < 3; i++) {
      bool lit = active == g + 1 && a < .3f && (int)(a / .1f) == i;
      hDisc(xs[g] + 40 + i * 9, y, lit ? 3.0f : 2.0f, lit ? 3.0f : 2.0f, HC_AQUA, ri(nSeg(t, 2.2f + .1f * g, 2.5f + .1f * g) * (lit ? 1 : .45f) * 255));
    }
  for (int i = 0; i < 3; i++) {
    float pop = nOutBack(nSeg(t, 1.9f + .15f * i, 2.35f + .15f * i));
    if (pop <= 0) continue;
    bool on = i == active, isDry = i == 0 && dry;
    uint32_t hue = isDry ? HC_WARM : HC_AQUA;
    int kind = isDry ? 3 : (i == 0 ? 0 : (i == 1 ? 1 : 2));
    float local = !on ? 0 : (i == 0 && flipping ? nSeg(a, .18f, 1) : a);
    float level = on ? nOutCubic(nSeg(local, 0, .28f)) * (1 - nInOutCubic(nSeg(local, .86f, 1))) : 0;
    float turn = i == 0 ? fmaxf(.04f, fabsf(cosf(3.14159f * flip))) : 1;
    float s = pop * (1 + .1f * level), sx = s * turn, cx = xs[i];
    hDisc(cx, y, r * sx, r * s, HC_DEEP, 255);
    IcoCtx ic = { cx, y, sx, s, 2.4f * s, HC_WHITE, 255 };
    drawIcon(kind, ic, local);
    if (level > .001f) {                                         // water fills the circle and the icon turns navy under it
      lv_area_t circ = { (lv_coord_t)ri(cx - r * sx), (lv_coord_t)ri(y - r * s), (lv_coord_t)(ri(cx + r * sx) - 1), (lv_coord_t)(ri(y + r * s) - 1) };
      lv_draw_mask_radius_param_t m; lv_draw_mask_radius_init(&m, &circ, LV_RADIUS_CIRCLE, false);
      int16_t id = lv_draw_mask_add(&m, NULL);
      float top = r + 4 - (2 * r + 8) * level;
      for (int px = (int)-r; px < (int)r; px += 3) {
        float wy = top + sinf(px / 9.0f + t * 7) * 2.4f * (1 - level * .8f);
        hRect(cx + px * sx, y + wy * s, cx + (px + 3) * sx, y + (r + 4) * s, hue, 255);
      }
      const lv_area_t *old = hc->clip_area;
      lv_area_t wa = { circ.x1, (lv_coord_t)ri(y + top * s), circ.x2, circ.y2 }, nc;
      if (_lv_area_intersect(&nc, old, &wa)) { hc->clip_area = &nc; IcoCtx in = ic; in.col = HC_NAVY; drawIcon(kind, in, local); hc->clip_area = old; }
      lv_draw_mask_remove_id(id); lv_draw_mask_free_param(&m);
    }
    hRing(cx, y, r * sx, r * s, 2 * s, on ? hue : HC_RING, 255);
    // labels
    int lop = ri(nSeg(t, 2.05f + .15f * i, 2.4f + .15f * i) * (i == 0 ? turn : 1) * 255);
    const char *label = i == 0 ? tr(isDry ? "Kering" : "Cuci") : tr(i == 1 ? "Bayar" : "Beres");
    float slide = i == 0 && flipping ? (flip < .5f ? -flip : 1 - flip) * 16 : 0;
    hText(label, cx, 305 + slide, &f_fredoka_20, on ? hue : HC_WHITE, lop);
    int dop = ri(nSeg(t, 2.05f + .15f * i, 2.4f + .15f * i) * 255);
    if (i == 0) for (int k = 0; k < 2; k++) hDisc(cx - 6 + 12 * k, 323, 3, 3, (k == 1) == dry ? (k ? HC_WARM : HC_AQUA) : HC_RING, dop);
    if (i == 1) hText(tr("QRIS"), cx, 323, &f_nunito_14, HC_MUTED, dop);
  }
}

static void homeButton(float t) {
  float p = nSeg(t, 2.35f, 2.85f);
  if (p <= 0 || !hVis(325, 415)) return;
  const float idle = fmaxf(0, t - H_INTRO), x = 28, y = 344 + (1 - nOutBack(p)) * 36, w = 264, h = 54;
  int op = ri(nSeg(t, 2.35f, 2.6f) * 255);
  if (idle > 0) {                                                // halo that invites a touch
    float k = fmodf(idle, 2.0f) / 1.3f;
    if (k < 1) { float g = nOutCubic(k) * 11; hOutline(x - g, y - g, x + w + g, y + h + g, ri(h / 2 + g), 2, HC_AQUA, ri(.65f * (1 - k) * 255)); }
  }
  float inset = homePressed ? 5.0f : 0;
  hRect(x + inset, y + inset / 2, x + w - inset, y + h - inset / 2, HC_AQUA, op, LV_RADIUS_CIRCLE);
  if (idle > 0) {                                                // a glint crosses the button once per cycle
    float k = nSeg(idle, 3.9f, 4.8f);
    if (k > 0 && k < 1) {
      lv_area_t ba = { (lv_coord_t)ri(x), (lv_coord_t)ri(y), (lv_coord_t)(ri(x + w) - 1), (lv_coord_t)(ri(y + h) - 1) };
      lv_draw_mask_radius_param_t m; lv_draw_mask_radius_init(&m, &ba, LV_RADIUS_CIRCLE, false);
      int16_t id = lv_draw_mask_add(&m, NULL);
      float gx = nMix(x - 60, x + w + 30, nInOutCubic(k));
      lv_draw_rect_dsc_t d; lv_draw_rect_dsc_init(&d); d.bg_color = lv_color_hex(HC_WHITE); d.bg_opa = 115; d.border_width = 0;
      lv_point_t pts[4] = { { (lv_coord_t)ri(gx), (lv_coord_t)ri(y + h) }, { (lv_coord_t)ri(gx + 20), (lv_coord_t)ri(y) }, { (lv_coord_t)ri(gx + 42), (lv_coord_t)ri(y) }, { (lv_coord_t)ri(gx + 22), (lv_coord_t)ri(y + h) } };
      lv_draw_polygon(hc, &d, pts, 4);
      lv_draw_mask_remove_id(id); lv_draw_mask_free_param(&m);
    }
  }
  hText(tr("Sentuh untuk mulai"), 148, y + h / 2 + 1, &f_fredoka_20, HC_NAVY, op);
  float nudge = fmaxf(0, sinf(idle * N_TAU)) * 3;
  hLine(264 + nudge, y + 20, 271 + nudge, y + 27, 3.2f, HC_NAVY, op); hLine(271 + nudge, y + 27, 264 + nudge, y + 34, 3.2f, HC_NAVY, op);
}

static void homeGear(float t) {
  int op = ri(nSeg(t, 2.4f, 2.9f) * 255);
  hDisc(292, 28, 17, 17, HC_DEEP, op);
  hText(LV_SYMBOL_SETTINGS, 292, 28, &lv_font_montserrat_16, HC_WHITE, op);
  hDisc(304, 14, 5, 5, homeOnline ? HC_OK : HC_OFF, op);
  hRing(304, 14, 5.5f, 5.5f, 2, HC_NAVY, op);
}

static void homeDraw(lv_event_t *e) {
  hc = lv_event_get_draw_ctx(e);
  float t = (homeNow - homeBegin) / 1000.0f;
  hRect(0, 0, SCREEN_W, SCREEN_H, HC_NAVY, 255);
  homeWater(t); homeRipples(t); homeMark(t); homeWordmark(t); homeSteps(t); homeButton(t);
  if (!homeChips && cfg.owner[0] && t > 2.6f) {
    char ow[64]; snprintf(ow, sizeof ow, "Dikelola oleh %s", cfg.owner);
    hText(ow, 160, 421, &f_nunito_14, HC_MUTED, ri(nSeg(t, 2.6f, 3.0f) * 255));
  }
  homeGear(t);
  if (homeDim > 0) hRect(0, 0, SCREEN_W, SCREEN_H, HC_NAVY, ri(homeDim * 255));
  hc = NULL;
}

static void homeInvalidate(int y1, int y2) { if (!homeObj) return; lv_area_t a = { 0, (lv_coord_t)y1, SCREEN_W - 1, (lv_coord_t)(y2 > SCREEN_H - 1 ? SCREEN_H - 1 : y2) }; lv_obj_invalidate_area(homeObj, &a); }

static void homeTick(lv_timer_t *) {
  if (!homeObj) return;
  homeNow = millis();
  float t = (homeNow - homeBegin) / 1000.0f;
  // no touch for H_REPLAY s after the opening: fade out, then play the opening again; a finger on the screen holds it off
  uint32_t quiet = lv_disp_get_inactive_time(NULL);
  float since = (homeNow - homeBegin) / 1000.0f - H_INTRO;
  if (t > H_INTRO && !homePressed) {
    float q = fminf(quiet / 1000.0f, since);
    float out = nSeg(q, H_REPLAY, H_REPLAY + .5f);
    homeDim = out;
    if (out >= 1) { homeRestart(); homeDim = 0; t = 0; }
  } else homeDim = fmaxf(0, homeDim - .1f);
  if (t > 1.7f && (sc[0].buf || sc[1].buf)) scFree();                            // the logo is back at its stored size: give the working buffers back
  int bob = t > H_INTRO ? -ri((1 - cosf((t - H_INTRO) / 6 * N_TAU * 2)) * 1.6f) : 0;
  if (t < H_INTRO + .2f || homeDim > 0 || bob != homeBobY) {
    homeBobY = bob;
    if (t < H_INTRO + .2f || homeDim > 0) homeInvalidate(0, SCREEN_H - 1);      // the opening moves all over the page
    else { homeInvalidate(40, 170); homeInvalidate(222, SCREEN_H - 1); }
  } else homeInvalidate(222, SCREEN_H - 1);                                      // steps, button and water
}

static void homeEvt(lv_event_t *e) {
  lv_event_code_t c = lv_event_get_code(e);
  if (c == LV_EVENT_DRAW_MAIN) homeDraw(e);
  else if (c == LV_EVENT_PRESSED) homePressed = true;
  else if (c == LV_EVENT_RELEASED || c == LV_EVENT_PRESS_LOST) homePressed = false;
  else if (c == LV_EVENT_CLICKED) showScreen(SC_SERVICE);
}

static void homeStop() {
  scFree();
  if (homeTimer) { lv_timer_del(homeTimer); homeTimer = NULL; }
  homeObj = NULL; homePressed = false;
}

static lv_obj_t *mkHome(lv_obj_t *scr) {
  homeStop();
  homeObj = lv_obj_create(scr);
  lv_obj_remove_style_all(homeObj);
  lv_obj_set_pos(homeObj, 0, 0);
  lv_obj_set_size(homeObj, SCREEN_W, SCREEN_H);
  lv_obj_clear_flag(homeObj, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_flag(homeObj, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_event_cb(homeObj, homeEvt, LV_EVENT_ALL, NULL);
  homeRestart();
  homeBobY = 0;
  homeTimer = lv_timer_create(homeTick, 40, NULL);
  return homeObj;
}

// ------------------------------------------------------------------ page transition: aqua water floods out from the finger, then drains
#define FL_FILL_MS   450
#define FL_HOLD_MS   350
#define FL_DRAIN_MS  520
static lv_obj_t *flObj = NULL;
static lv_timer_t *flTimer = NULL;
static bool flActive = false, flSwapped = false;
static uint32_t flAt = 0, flNow = 0;
static float flX = 160, flY = 240;
static int flPrevR = 0, flPrevEdge = -100;
static float flPrevD = 0;

static float flReach() {
  float dx = fmaxf(flX, SCREEN_W - flX), dy = fmaxf(flY, SCREEN_H - flY);
  return hypotf(dx, dy) + 10;
}
static void flState(float *fill, float *d, float *a) {
  float ms = (float)(flNow - flAt);
  *a = ms / 1000.0f;
  *fill = nInOutCubic(nClamp(ms / FL_FILL_MS));
  *d = nInOutCubic(nSeg(ms, FL_FILL_MS + FL_HOLD_MS, FL_FILL_MS + FL_HOLD_MS + FL_DRAIN_MS));
}

static void flDraw(lv_event_t *e) {
  if (!flActive) return;
  hc = lv_event_get_draw_ctx(e);
  float fill, d, a; flState(&fill, &d, &a);
  float ms = (float)(flNow - flAt);
  if (ms < FL_FILL_MS) {
    float r = flReach() * fill;
    hDisc(flX, flY, r, r, HC_AQUA, 255);
  } else if (d <= 0) {
    hRect(0, 0, SCREEN_W, SCREEN_H, HC_AQUA, 255);
  } else {
    float edge = nMix(-14, SCREEN_H + 14, d);
    for (int x = 0; x < SCREEN_W; x += 6) hRect(x, edge + sinf((x + 3) / 34.0f + a * 9) * 10, x + 6, SCREEN_H, HC_AQUA, 255);
  }
  // the logo mark pops out of the water while it covers the screen
  float pop = nOutBack(nSeg(ms / 1000.0f, FL_FILL_MS * .6f / 1000.0f, (FL_FILL_MS + 250) / 1000.0f));
  if (pop > 0 && d < .4f) {
    float cy = 240 + d * 60, z = 1.2f * pop * (1 + sinf(a * 8) * .02f);
    hBrand(true, 160, cy + brand_mark_l.header.h * z / 2, z, HC_NAVY, ri((1 - nSeg(d, 0, .25f)) * 255));
  }
  hc = NULL;
}

static void flInv(int x1, int y1, int x2, int y2) {
  if (x1 < 0) x1 = 0;
  if (y1 < 0) y1 = 0;
  if (x2 > SCREEN_W - 1) x2 = SCREEN_W - 1;
  if (y2 > SCREEN_H - 1) y2 = SCREEN_H - 1;
  if (x2 < x1 || y2 < y1 || !flObj) return;
  lv_area_t ar = { (lv_coord_t)x1, (lv_coord_t)y1, (lv_coord_t)x2, (lv_coord_t)y2 };
  lv_obj_invalidate_area(flObj, &ar);
}

static void flTick(lv_timer_t *) {
  flNow = millis();
  float fill, d, a; flState(&fill, &d, &a);
  uint32_t ms = flNow - flAt;
  if (ms < FL_FILL_MS) {
    // ring between the old and the new circle: the new bounding box minus the square already inside the old circle
    int r = (int)(flReach() * fill) + 2, rs = (int)(flPrevR * 0.70f);
    int x1 = (int)flX - r, x2 = (int)flX + r, y1 = (int)flY - r, y2 = (int)flY + r;
    int ix1 = (int)flX - rs, ix2 = (int)flX + rs, iy1 = (int)flY - rs, iy2 = (int)flY + rs;
    flInv(x1, y1, x2, iy1 - 1); flInv(x1, iy2 + 1, x2, y2); flInv(x1, iy1, ix1 - 1, iy2); flInv(ix2 + 1, iy1, x2, iy2);
    flPrevR = r - 2;
  } else {
    if (!flSwapped) {                                        // the screen is covered: build the next page now
      flSwapped = true;
      swapNow(pendingScr, false);
      if (pendingScr == SC_IDLE) homeRestart();
      flInv(60, 100, 260, 380);
    }
    if (d > 0) {
      int e0 = (int)nMix(-14, SCREEN_H + 14, flPrevD), e1 = (int)nMix(-14, SCREEN_H + 14, d);
      flInv(0, (e0 < e1 ? e0 : e1) - 14, SCREEN_W - 1, (e1 > e0 ? e1 : e0) + 14);
      if (d < .5f) flInv(60, 100, 260, 380);
      flPrevD = d;
    } else if (ms < FL_FILL_MS + 260) flInv(60, 100, 260, 380);       // the logo pops
  }
  if (ms >= FL_FILL_MS + FL_HOLD_MS + FL_DRAIN_MS) {
    flActive = false;
    scFree();
    lv_obj_clear_flag(flObj, LV_OBJ_FLAG_CLICKABLE);
    if (flTimer) { lv_timer_del(flTimer); flTimer = NULL; }
    busy = false;
    lastActMs = millis();
  }
}

static void flEnsure() {
  if (flObj) return;
  flObj = lv_obj_create(lv_layer_top());
  lv_obj_remove_style_all(flObj);
  lv_obj_set_pos(flObj, 0, 0);
  lv_obj_set_size(flObj, SCREEN_W, SCREEN_H);
  lv_obj_clear_flag(flObj, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_clear_flag(flObj, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_event_cb(flObj, flDraw, LV_EVENT_DRAW_MAIN, NULL);
}

// start a transition to `id`; the page swap itself happens inside flTick while the water covers the screen
static void floodStart(Scr id) {
  flEnsure();
  pendingScr = id;
  flX = SCREEN_W / 2; flY = SCREEN_H / 2;
  if (lv_disp_get_inactive_time(NULL) < 600) {                // a touch started this: flood from the finger
    lv_indev_t *in = lv_indev_get_next(NULL);
    lv_point_t p;
    if (in) { lv_indev_get_point(in, &p); flX = p.x; flY = p.y; }
  }
  flActive = true; flSwapped = false; flPrevR = 0; flPrevD = 0;
  flAt = flNow = millis();
  lv_obj_add_flag(flObj, LV_OBJ_FLAG_CLICKABLE);              // swallow touches until the page is back
  lv_obj_move_foreground(flObj);
  if (flTimer) lv_timer_del(flTimer);
  flTimer = lv_timer_create(flTick, 30, NULL);
}
