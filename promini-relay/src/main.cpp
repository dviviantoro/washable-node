/*
 * washable relay controller - Arduino Pro Mini (ATmega328P, 3.3 V / 8 MHz)
 *
 * Talks JSON lines to the kiosk (ESP32) on the hardware UART (D0 RX, D1 TX, RELAY_LINK_BAUD 8N1) and drives 8 relays:
 *   channels 1-4 = wash machine, channels 5-8 = dryer (the roles of each channel are decided by the ESP32).
 * Protocol: docs/relay-protocol.md. Protocol logic: src/ctrl_core.h (host-tested).
 *
 * Wiring: ESP32 GPIO1 (TX0) -> D0 (RXI), ESP32 GPIO3 (RX0) <- D1 (TXO), common GND, both 3.3 V.
 */
#include <Arduino.h>
#include <avr/io.h>
#include <avr/wdt.h>
#include "ctrl_core.h"

#define FW_VERSION          "0.2.0"
#ifndef RELAY_ACTIVE_HIGH                          // set to 0 by the _active_low environment in platformio.ini
#define RELAY_ACTIVE_HIGH   1                      // 0 for relay boards that switch on with a LOW input
#endif

// Relay outputs, channel 1..8 = D2..D9 (D0/D1 are the serial link, D13 is the on-board LED).
static const uint8_t RELAY_PIN[CTRL_RELAYS] = { 2, 3, 4, 5, 6, 7, 8, 9 };

// Reset flags, saved before the watchdog can bite again. Optiboot clears MCUSR but leaves the flags in r2, so look at both.
static uint8_t resetFlags __attribute__((section(".noinit")));
void saveResetFlags() __attribute__((naked, used, section(".init3")));
void saveResetFlags() {
  uint8_t r2v;
  __asm__ __volatile__("mov %0, r2" : "=r"(r2v));
  resetFlags = MCUSR ? MCUSR : r2v;
  MCUSR = 0;
  wdt_disable();                                   // a watchdog reset leaves the watchdog running with a short timeout
}

static void txFrame(const char *f, size_t n) { Serial.write((const uint8_t *)f, n); }
static void relayWrite(uint8_t ch, bool on) {
  digitalWrite(RELAY_PIN[ch], (on == (RELAY_ACTIVE_HIGH != 0)) ? HIGH : LOW);
}

// Why did we restart? Reported to the kiosk in the hello reply so a watchdog or brown-out reset shows up in its log.
static const char *resetCause() {
  if (resetFlags & _BV(WDRF)) return "iwdg";       // protocol name kept from the first controller: "watchdog reset"
  if (resetFlags & _BV(BORF)) return "power";      // brown-out
  if (resetFlags & _BV(PORF)) return "power";
  if (resetFlags & _BV(EXTRF)) return "pin";
  return "other";
}

static CtrlHooks hooks = { txFrame, relayWrite };
static Controller ctrl(hooks, FW_VERSION);

static char line[160];                             // the longest command the kiosk sends is about 100 bytes; RAM is only 2 KB
static size_t lineLen = 0;
static bool lineOverflow = false;

void setup() {
  // relays first: make sure they are off before anything else happens
  for (uint8_t i = 0; i < CTRL_RELAYS; i++) {
    digitalWrite(RELAY_PIN[i], RELAY_ACTIVE_HIGH ? LOW : HIGH);
    pinMode(RELAY_PIN[i], OUTPUT);
  }
  Serial.begin(RELAY_LINK_BAUD);
  ctrl.setResetCause(resetCause());
  ctrl.begin(millis());
  wdt_enable(WDTO_2S);                             // 2 s watchdog: a hung MCU resets and relays go off
}

void loop() {
  wdt_reset();
  uint32_t now = millis();
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      if (!lineOverflow && lineLen) { line[lineLen] = 0; ctrl.onLine(line, lineLen, now); }
      lineLen = 0;
      lineOverflow = false;
    } else if (lineLen < sizeof line - 1) {
      line[lineLen++] = c;
    } else {
      lineOverflow = true;
    }
  }
  ctrl.tick(now);
  // MCU supply/temperature are reported as 0 (unknown), as before.
}
