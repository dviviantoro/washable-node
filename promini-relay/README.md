# washable - relay controller (Arduino Pro Mini)

Firmware for an **Arduino Pro Mini 3.3 V / 8 MHz** (ATmega328P, 32 KB flash, 2 KB RAM) that switches 8 relays for the washable kiosk:
channels 1-4 wash machine, 5-8 dryer. It talks JSON lines to the kiosk ESP32 over the hardware UART and enforces the safety rules itself.
Part of the [washable monorepo](../README.md); protocol: [../docs/relay-protocol.md](../docs/relay-protocol.md).

## The board

Use the **3.3 V / 8 MHz** Pro Mini, so its serial pins talk to the ESP32 directly. The **5 V / 16 MHz** version would need a level shifter on its TX line.
There is no USB port on the Pro Mini: flash it through a **3.3 V FTDI / USB-serial adapter** on the 6-pin header, [from the browser](https://dviviantoro.github.io/washable-node/) or with PlatformIO (see [Build and flash](#build-and-flash)).
The 3.3 V board normally ships with the old Arduino bootloader (ATmegaBOOT, 57600 baud). Flashing and the [watchdog](#watchdog) work with it and with Optiboot, so no ISP programmer is needed.

### Pins used by this firmware

![Arduino Pro Mini pinout with the washable connections](../docs/img/promini-board-pinout.svg)

| Function | Pin | Connected to |
|---|---|---|
| Relay channel 1 (wash) | D2 | relay board IN1 |
| Relay channel 2 (wash) | D3 | IN2 |
| Relay channel 3 (wash) | D4 | IN3 |
| Relay channel 4 (wash) | D5 | IN4 |
| Relay channel 5 (dry) | D6 | IN5 |
| Relay channel 6 (dry) | D7 | IN6 |
| Relay channel 7 (dry) | D8 | IN7 |
| Relay channel 8 (dry) | D9 | IN8 |
| UART RX (RXI) | D0 | ESP32 GPIO1 (TX0) |
| UART TX (TXO) | D1 | ESP32 GPIO3 (RX0) |
| Power | RAW (5 V in) or VCC (3.3 V), GND | shared 5 V supply and common ground |
| Programming | FTDI header (DTR, RXI, TXO, VCC, GND) | 3.3 V USB-serial adapter |

D13 (on-board LED) and A0-A3, D10-D12 are left free. The mapping is one array, `RELAY_PIN`, in `src/main.cpp`.
**Serial link: 57600 8N1, 3.3 V logic** (`RELAY_LINK_BAUD` in `shared/relay_proto/relay_proto.h`, used by both boards). 115200 would be 3.5 % off on an 8 MHz AVR, 57600 only 2.1 %.
The ESP32 console shares these wires, so its serial monitor runs at 57600 as well.
**Check the pins against your board's silkscreen before connecting loads.**

- Relay boards differ. The default build is **active-high**; for an **active-low** board (most 8-channel opto modules) build `promini_3v3_8mhz_active_low`, or choose it on the flasher page. If all 8 relays click on at power-up, you flashed the other one.
- For about a second after power-up (while the bootloader waits) the pins float as inputs. Relay boards with an optocoupler input normally ignore that; if yours clicks, add a 10 k resistor from each input to its idle level.
- Use an opto-isolated relay board, fuses, and a hardware emergency stop that does not depend on software.
- D0/D1 are shared between the ESP32 link and the FTDI header: **unplug the ESP32 TX wire while uploading** to the Pro Mini, and unplug the Pro Mini TX wire (D1) while flashing the ESP32 over USB.

Complete system wiring (ESP32, Pro Mini, relay board, power):

![System wiring](../docs/img/wiring.svg)

## Flow process

What the controller does from power-up (all of it is in `src/ctrl_core.h`, host-tested):

```mermaid
flowchart TD
  B([Power on / reset]) --> O[All 8 relays OFF<br/>watchdog started 2 s]
  O --> Q{Valid frame<br/>from the ESP32?}
  Q -- not yet --> Q
  Q -- yes --> L[Link up]
  L --> F[Receive line, check CRC-16]
  F -- bad CRC --> N[reply nack crc] --> F
  F -- hello / status --> A[reply ack]
  F -- hb --> H[reply hb with relay mask + uptime<br/>refresh failsafe timer]
  F -- relay on/off --> V{channels valid,<br/>ttl 1..7200 s for ON?}
  V -- no --> N2[reply nack bad_ch / ttl / conflict]
  V -- yes --> R[switch relays, store the ttl deadline] --> A2[reply ack with new mask]
  A --> F
  H --> F
  A2 --> F
  L -.-> T1{ttl of a relay over?}
  T1 -- yes --> T2[that relay OFF, send evt relay why=ttl]
  L -.-> T3{no frame for 3 s?}
  T3 -- yes --> T4[ALL relays OFF, evt failsafe when the link is back]
  L -.-> WD[Program hung for 2 s: watchdog switches<br/>relays OFF and restarts the firmware]
```

### Safety rules

1. All relays off at power-up and after every restart; a 2 s [watchdog](#watchdog) is enabled.
2. No valid frame for 3 s -> all relays off.
3. Every "on" needs a time limit (`ttl`, 1..7200 s) and switches off by itself.
4. Silent until it has heard the ESP32 (so flashing the ESP32 over the shared USB lines is not disturbed).

### Watchdog

If the main loop stops for 2 s, the watchdog interrupt switches all relays off and restarts the firmware. The kiosk sees the uptime drop, says hello again (the reply says `rst: iwdg`) and re-sends the relays of a running cycle.

The restart is a jump to the start of the firmware, not a chip reset, on purpose: the stock bootloader (ATmegaBOOT) never switches the watchdog off, so after a watchdog reset the chip keeps being reset inside it until the power is removed.

One case still ends in a chip reset: a hang with interrupts disabled. The interrupt cannot run, so the hardware resets the chip 2 s later and the relays drop. With the stock bootloader the controller then stays down until its **power is removed** (the reset button is not enough).
Optiboot, burned once with an ISP programmer (for example from [MiniCore](https://github.com/MCUdude/MiniCore)), recovers from this case too.

The restart was checked on a simulated ATmega328P with the stock bootloader, not yet on a board. The simulator cannot produce the reset of the interrupts-disabled case; that part rests on the datasheet.

## Communication with the ESP32

Newline-delimited JSON with a CRC, 57600 8N1, 3.3 V, on the hardware UART (D1 TX / D0 RX) <-> ESP32 UART0 (GPIO3 RX / GPIO1 TX).

```mermaid
sequenceDiagram
  participant K as ESP32 kiosk
  participant S as Pro Mini (this firmware)
  Note over S: boot: relays OFF, silent
  K->>S: cmd hello (fw, machine id)
  S-->>K: ack (fw, relays=8)
  loop every 1 s
    K->>S: hb (seq)
    S-->>K: hb (seq, mask, up)
  end
  K->>S: cmd relay on=[1] ttl=60
  S-->>K: ack (mask)
  Note over S: after 60 s: relay OFF, evt relay why=ttl
  K--xS: link lost 3 s
  Note over S: failsafe, ALL relays OFF
```

Example frames (`{json}*CRC16`):

```
{"v":1,"id":1,"t":"cmd","op":"hello","fw":"1.1.0","machine":"03"}*F787
{"v":1,"id":12,"t":"cmd","op":"relay","on":[1,2],"off":[3,4],"ttl":10}*EA17
{"v":1,"t":"hb","seq":42}*9ADA
{"v":1,"t":"nack","id":13,"err":"bad_ch"}*356C
```

The full command and reply list, error codes and the CRC definition are in [../docs/relay-protocol.md](../docs/relay-protocol.md).
The kiosk side is `esp32-kiosk/src/relay_link.cpp`; the **Tes relay** page in the kiosk settings switches the 8 channels one by one for installation.

## Build and flash

Connect the adapter (**3.3 V!**) to the FTDI header: GND to GND, 3V3 to VCC, its RX to TXO, its TX to RXI, DTR to DTR. DTR resets the board into the bootloader; without that wire, press the reset button as the upload starts.
Switch the 5 V supply off and unplug the ESP32 TX wire from RXI first.

**From the browser:** open the [firmware flasher](https://dviviantoro.github.io/washable-node/), choose your relay board type and press *Flash relay driver*. It writes the firmware, reads it back and asks the controller for its version.

**With PlatformIO:**

```bash
pio run                                            # build (about 9 KB flash, 1.5 KB RAM)
pio run -t upload                                  # active-high relay board (set upload_port if there is more than one serial port)
pio run -e promini_3v3_8mhz_active_low -t upload   # active-low relay board
```

`pio run` also writes `.pio/build/promini_3v3_8mhz/firmware.hex`, which is the file the release workflow attaches.

RAM is the tight resource (2 KB): every message is built in one shared 176-byte buffer, and the receive line buffer is 160 bytes. Static usage is about 1.5 KB; the deepest call chain adds roughly 250 bytes of stack. Re-check with `pio run` after any change to `ctrl_core.h` (a build alone does not show stack use).

## Tests

`python3 test/test_controller.py` (from this folder, or `./tests/run_host_tests.sh` from the repo root) compiles `src/ctrl_core.h` for the host and checks the handshake, safety timer, heartbeat loss, error replies and the silence rules.
`../tools/relay_sim.py` does the opposite job: it pretends to be this controller so the ESP32 can be tested without the board.
The host tests run the protocol core only; the AVR-specific parts (`main.cpp`: pins, watchdog, reset cause) are checked by building, not on a board.

## Layout

```
platformio.ini      builds for the Pro Mini 3.3 V / 8 MHz: promini_3v3_8mhz (default) and ..._active_low
src/ctrl_core.h     protocol + safety logic (hardware independent, host-tested)
src/main.cpp        UART, relay pins, watchdog, reset cause, main loop
test/               host test driver + test script
../shared/relay_proto/relay_proto.h   framing / CRC / parsing / link speed shared with the ESP32 firmware
```
