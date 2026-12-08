// Host test driver: reads "T<ms> <line>" from stdin (simulated clock + received line), prints what the controller sends.
// Lines starting with "TICK <ms>" only advance time; "RS485 <hex>" = bytes arriving from the meters (read at the next tick).
// Output lines: "TX <frame>", "RELAY <ch> <0|1>", "BUS <hex>" (what is sent to the meters).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <deque>
#include "../src/ctrl_core.h"

static std::deque<uint8_t> fromMeters;
static void busWrite(const uint8_t *d, size_t n) { printf("BUS "); for (size_t i = 0; i < n; i++) printf("%02X", d[i]); printf("\n"); fflush(stdout); }
static int busRead() { if (fromMeters.empty()) return -1; int c = fromMeters.front(); fromMeters.pop_front(); return c; }
static PzemBus meters(busWrite, busRead);

static void tx(const char *f, size_t n) { printf("TX %.*s", (int)n, f); fflush(stdout); }
static void relay(uint8_t ch, bool on) { printf("RELAY %u %d\n", ch + 1, on ? 1 : 0); fflush(stdout); }

int main() {
  CtrlHooks h = { tx, relay, &meters };
  Controller c(h, "0.1.0");
  c.setResetCause("iwdg");
  c.begin(0);
  char line[512];
  while (fgets(line, sizeof line, stdin)) {
    size_t n = strlen(line);
    while (n && (line[n - 1] == '\n' || line[n - 1] == '\r')) line[--n] = 0;
    if (!strncmp(line, "RS485 ", 6)) {
      for (const char *p = line + 6; p[0] && p[1]; p += 2) { char h2[3] = { p[0], p[1], 0 }; fromMeters.push_back((uint8_t)strtoul(h2, nullptr, 16)); }
      continue;
    }
    if (!strncmp(line, "TICK ", 5)) { uint32_t at = (uint32_t)strtoul(line + 5, nullptr, 10); c.tick(at); meters.tick(at); continue; }
    if (line[0] == 'T') {
      char *sp = strchr(line, ' ');
      uint32_t now = (uint32_t)strtoul(line + 1, nullptr, 10);
      c.tick(now);
      if (sp) c.onLine(sp + 1, strlen(sp + 1), now);
      c.tick(now);
      meters.tick(now);
    }
  }
  return 0;
}
