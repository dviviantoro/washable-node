# washable - relay controller (Arduino Pro Mini)

Firmware for an **Arduino Pro Mini** (ATmega328P, 8 or 16 MHz, 32 KB flash, 2 KB RAM) that switches 4 relays for the washable kiosk
(1-2 wash machine, 3-4 dryer) and reads two power meters over RS485. It talks JSON lines to the kiosk ESP32 over the hardware UART and enforces the safety rules itself.
Part of the [washable monorepo](../README.md); protocol: [../docs/relay-protocol.md](../docs/relay-protocol.md).

## The board

| Board | Build | Wire to the ESP32 | USB-serial adapter |
|---|---|---|---|
| 3.3 V / 8 MHz | `promini_8mhz` | directly | 3.3 V |
| 5 V / 16 MHz | `promini_16mhz` (default) | **through a divider on TXO** | 5 V |

- The firmware depends only on the **frequency**, marked on the crystal. With the wrong build the board runs, but talks at 115200 or 28800 baud instead of 57600; the browser flasher notices and says so.
- **5 V board:** the ESP32 cannot take 5 V. Put **1 kΩ between D1 (TXO) and ESP32 GPIO3, and 2 kΩ from GPIO3 to GND**. The other direction (ESP32 TX to RXI) needs nothing.
- **16 MHz on 3.3 V** is outside the chip's rating (about 13 MHz at 3.3 V). It runs on the bench; do not rely on it in a machine.

There is no USB port on the Pro Mini: flash it through an **FTDI / USB-serial adapter** on the 6-pin header, [from the browser](https://dviviantoro.github.io/washable-node/) or with PlatformIO (see [Build and flash](#build-and-flash)).
The Pro Mini normally ships with the old Arduino bootloader (ATmegaBOOT, 57600 baud). Flashing and the [watchdog](#watchdog) work with it and with Optiboot, so no ISP programmer is needed.

### Pins used by this firmware

![Arduino Pro Mini pinout with the washable connections](../docs/img/promini-board-pinout.svg)

| Function | Pin | Connected to |
|---|---|---|
| Relay 1 (wash) | A0 | relay board IN1 |
| Relay 2 (wash) | A1 | IN2 |
| Relay 3 (dry) | D7 | IN3 |
| Relay 4 (dry) | D6 | IN4 |
| RS485 receive | D8 | RS485 module, data out (to the Pro Mini) |
| RS485 send | D9 | RS485 module, data in (from the Pro Mini) |
| UART RX (RXI) | D0 | ESP32 GPIO1 (TX0) |
| UART TX (TXO) | D1 | ESP32 GPIO3 (RX0); divider on a 5 V board |
| Power | RAW (5 V in), GND | shared 5 V supply and common ground |
| Programming | FTDI header (DTR, RXI, TXO, VCC, GND) | USB-serial adapter at the board's voltage |

D2-D5, D10-D13 and A2-A3 are left free (D10 has no PWM: the RS485 port uses Timer1). The relay mapping is one array, `RELAY_PIN`, in `src/main.cpp`.
**Serial link: 57600 8N1** (`RELAY_LINK_BAUD` in `shared/relay_proto/relay_proto.h`, used by both boards). 115200 would be 3.5 % off on an 8 MHz AVR, 57600 only 2.1 %.
The ESP32 console shares these wires, so its serial monitor runs at 57600 as well.
**Check the pins against your board's silkscreen before connecting loads.**

- A relay closes when its pin is **HIGH** and is open otherwise. Check this on your relay board with the loads disconnected: all four must be open after power-up.
- For about a second after power-up (while the bootloader waits) the pins float as inputs. If your relay board clicks then, add a 10 k resistor from each input to GND.
- Use fuses and a hardware emergency stop that does not depend on software.
- D0/D1 are shared between the ESP32 link and the FTDI header: **unplug the ESP32 TX wire while uploading** to the Pro Mini, and unplug the Pro Mini TX wire (D1) while flashing the ESP32 over USB.

## Power meters

Two **PZEM-014** (10 A, direct) or **PZEM-016** (100 A, clamp coil) AC meters share one RS485 line: the washer's at Modbus address **1**, the dryer's at **2**, 9600 8N1. The controller reads one every 500 ms and passes the readings to the kiosk when asked.

- **RS485 module:** one that switches direction by itself (no DE/RE pins). Power it from the Pro Mini's **VCC**, so D8 never sees more than the board's own voltage. On a 3.3 V board, a module that only works at 5 V needs a voltage divider before D8.
- Module names for the data pins differ (TXD may mean "to your TXD" or "my output"). D8 receives and D9 sends; if no meter answers, try swapping the two wires.
- **Meter side:** A to A, B to B (and GND). Each meter powers its own RS485 side from the mains and puts 5 V on that connector: leave the 5 V pin open.
- Wire a meter's L/N **before** the relay. A meter powered through the relay only answers while the relay is closed.
- Mains wiring is work for a qualified person.

**Addresses.** Every new meter has address 1, so set the dryer's once. Connect **only the dryer meter** to the RS485 line, open Settings -> *Tes relay* on the kiosk and press **Jadikan kering** (use for dryer). Then connect the washer meter as well. Both should show readings on that page.
If a meter ends up with the wrong address, connect it alone and press the button for the one you want.

Complete system wiring (ESP32, Pro Mini, relay board, power):

![System wiring](../docs/img/wiring.svg)

## Flow process

What the controller does from power-up (all of it is in `src/ctrl_core.h`, host-tested):

```mermaid
flowchart TD
  B([Power on / reset]) --> O[All 4 relays OFF<br/>watchdog started 2 s]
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
  S-->>K: ack (fw, relays=4)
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
The kiosk side is `esp32-kiosk/src/relay_link.cpp`; the **Tes relay** page in the kiosk settings switches the 4 relays one by one and shows the two meters.

## Build and flash

Set the adapter to the board's voltage and connect it to the FTDI header: GND to GND, its 3V3 or 5V to VCC, its RX to TXO, its TX to RXI, DTR to DTR. DTR resets the board into the bootloader; without that wire, press the reset button as the upload starts.
Switch the 5 V supply off and unplug the ESP32 TX wire from RXI first.

**From the browser:** open the [firmware flasher](https://dviviantoro.github.io/washable-node/), choose the board's frequency and voltage, and press *Flash relay driver*. It writes the firmware, reads it back and asks the controller for its version.
The same card can then [switch each relay](../web-flasher/README.md#test-the-relays) to check the wiring, without the kiosk.

**With PlatformIO:**

```bash
pio run                              # build for 16 MHz, the default (about 12 KB flash, 1.2 KB RAM)
pio run -t upload                    # set upload_port if there is more than one serial port
pio run -e promini_8mhz -t upload    # the same for an 8 MHz board
```

The build also writes `.pio/build/<environment>/firmware.hex`; the release workflow attaches both frequencies. The build downloads one library, [AltSoftSerial](https://github.com/PaulStoffregen/AltSoftSerial), for the RS485 port.

RAM is the tight resource (2 KB): every message is built in one shared 176-byte buffer, the receive line buffer is 160 bytes, and the message texts stay in flash (`CTRL_PRINTF` in `ctrl_core.h`). Use that macro for new messages: a plain string literal costs RAM. Static usage is about 1.2 KB, and the stack peaked at 164 bytes in a simulator run.

## Tests

`python3 test/test_controller.py` (from this folder, or `./tests/run_host_tests.sh` from the repo root) compiles `src/ctrl_core.h` and `src/pzem.h` for the host and checks the handshake, safety timer, heartbeat loss, error replies, the silence rules and the meter protocol against a fake meter.
`../tools/relay_sim.py` does the opposite job: it pretends to be this controller so the ESP32 can be tested without the board.
The AVR-specific parts (`main.cpp`: pins, RS485 port, watchdog, reset cause) have no automated test, and nothing here has run against a real meter yet.

## Layout

```
platformio.ini      builds for the 8 MHz and 16 MHz Pro Mini
src/ctrl_core.h     protocol + safety logic (hardware independent, host-tested)
src/pzem.h          the two power meters, Modbus-RTU (hardware independent, host-tested)
src/main.cpp        UART, RS485 port, relay pins, watchdog, reset cause, main loop
test/               host test driver + test script
../shared/relay_proto/relay_proto.h   framing / CRC / parsing / link speed shared with the ESP32 firmware
```
