/*
 * washable relay controller - Arduino Pro Mini (ATmega328P, 8 or 16 MHz)
 *
 * Talks JSON lines to the kiosk (ESP32) on the hardware UART (D0 RX, D1 TX, RELAY_LINK_BAUD 8N1), drives 4 relays
 * (1+2 = washer, 3+4 = dryer; the roles are decided by the ESP32) and reads two PZEM-014/016 power meters over RS485.
 * Protocol: docs/relay-protocol.md. Logic: src/ctrl_core.h and src/pzem.h (both host-tested).
 *
 * Wiring: ESP32 GPIO1 (TX0) -> D0 (RXI), ESP32 GPIO3 (RX0) <- D1 (TXO), common GND. A 5 V board needs a divider on TXO.
 *         relay 1 = A0, relay 2 = A1, relay 3 = D7, relay 4 = D6 (HIGH closes the relay)
 *         RS485 module: D8 receives, D9 sends; the module switches direction by itself.
 *
 * Watchdog: if loop() stops for 2 s, the watchdog interrupt switches the relays off and restarts the firmware by jumping to
 * its start. It does not reset the chip on purpose: after a watchdog reset the stock Pro Mini bootloader (ATmegaBOOT) keeps
 * being reset until the power is removed. Only if the interrupt cannot run does the watchdog reset the chip, 2 s later.
 */
#include <Arduino.h>
#include <AltSoftSerial.h>
#include <avr/interrupt.h>
#include <avr/io.h>
#include <avr/wdt.h>
#include "ctrl_core.h"

#define FW_VERSION          "0.3.0"

// Relay outputs, relay 1..4. A HIGH pin closes the relay.
static const uint8_t RELAY_PIN[CTRL_RELAYS] = { A0, A1, 7, 6 };

// RS485 to the meters on D8 (RX) / D9 (TX), the two pins AltSoftSerial works on (it uses Timer1). Unlike SoftwareSerial it
// does not keep interrupts off for a whole byte, so nothing is lost on the 57600 baud link to the kiosk meanwhile.
static AltSoftSerial rs485;
static void busWrite(const uint8_t *d, size_t n) { rs485.write(d, n); }
static int busRead() { return rs485.read(); }
static PzemBus meters(busWrite, busRead);

// Reset flags, saved before the watchdog can bite again. Newer Optiboot builds clear MCUSR but leave the flags in r2, so look at both.
// After the watchdog interrupt's restart neither means anything (there was no reset); softRestart says what happened.
#define SOFT_RESTART_MARK   0x57D09A3CUL
static uint8_t resetFlags __attribute__((section(".noinit")));
static uint32_t softRestart __attribute__((section(".noinit")));
void saveResetFlags() __attribute__((naked, used, section(".init3")));
void saveResetFlags() {
  uint8_t r2v;
  __asm__ __volatile__("mov %0, r2" : "=r"(r2v));
  resetFlags = MCUSR ? MCUSR : r2v;
  if (softRestart == SOFT_RESTART_MARK) resetFlags = _BV(WDRF);
  softRestart = 0;
  MCUSR = 0;
  wdt_disable();                                   // a watchdog reset leaves the watchdog running with a short timeout
}

static void txFrame(const char *f, size_t n) { Serial.write((const uint8_t *)f, n); }
static void relayWrite(uint8_t ch, bool on) { digitalWrite(RELAY_PIN[ch], on ? HIGH : LOW); }
static void relaysOff() {
  for (uint8_t i = 0; i < CTRL_RELAYS; i++) relayWrite(i, false);
}

// 2 s without wdt_reset(). The watchdog is now in reset mode, so it still bites if this restart goes wrong;
// the start-up code (saveResetFlags) switches it off again.
ISR(WDT_vect) {
  relaysOff();
  softRestart = SOFT_RESTART_MARK;
  UCSR0B = 0;                                      // a jump resets no hardware: stop the UART and its interrupts
  TIMSK1 = 0;                                      // and the timer interrupts of the RS485 port
  asm volatile("jmp 0");
}

// Why did we restart? Reported to the kiosk in the hello reply so a watchdog or brown-out reset shows up in its log.
static const char *resetCause() {
  if (resetFlags & _BV(WDRF)) return "iwdg";       // protocol name kept from the first controller: "watchdog reset"
  if (resetFlags & _BV(BORF)) return "power";      // brown-out
  if (resetFlags & _BV(PORF)) return "power";
  if (resetFlags & _BV(EXTRF)) return "pin";
  return "other";
}

static CtrlHooks hooks = { txFrame, relayWrite, &meters };
static Controller ctrl(hooks, FW_VERSION);

static char line[160];                             // the longest command the kiosk sends is about 100 bytes; RAM is only 2 KB
static size_t lineLen = 0;
static bool lineOverflow = false;

void setup() {
  // relays first: make sure they are off before anything else happens
  relaysOff();                                     // sets the level while the pins are still inputs
  for (uint8_t i = 0; i < CTRL_RELAYS; i++) pinMode(RELAY_PIN[i], OUTPUT);
  Serial.begin(RELAY_LINK_BAUD);
  rs485.begin(PZEM_BAUD);
  ctrl.setResetCause(resetCause());
  ctrl.begin(millis());
  wdt_enable(WDTO_2S);                             // 2 s watchdog ...
  WDTCSR |= _BV(WDIE);                             // ... interrupt first (ISR above), chip reset only if that cannot run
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
  meters.tick(now);
  // MCU supply/temperature are reported as 0 (unknown), as before.
}
