# Relay link protocol (ESP32 <-> Arduino Pro Mini)

The kiosk (ESP32) drives the relay controller (Arduino Pro Mini, ATmega328P at 8 or 16 MHz, 4 relays: 1-2 wash, 3-4 dry, and two power meters) over a serial link
with one JSON object per line. The ESP32 decides *what* to switch; the controller enforces the safety rules.

## Wiring

| ESP32-3248S035 | Arduino Pro Mini |
|---|---|
| GPIO1 (TX0) | D0 (RXI) |
| GPIO3 (RX0) | D1 (TXO) |
| GND | GND |

57600 8N1 (`RELAY_LINK_BAUD` in `shared/relay_proto/relay_proto.h`), The ESP32 side is 3.3 V: a 5 V Pro Mini needs a [divider on D1](../promini-relay/README.md#the-board). 57600 because the 8 MHz Pro Mini is 2.1 % off at that speed but 3.5 % off at 115200; the ESP32 console shares the wires, so its serial monitor uses 57600 too. GPIO1/GPIO3 are also the USB console of the ESP32, so:

- The ESP32's normal log text goes down the same wire. The controller ignores every line that is not a `{...}*CRC` frame.
- ESP32 serial debug keys are typed as lines starting with `#` (e.g. `#h` + Enter) so they cannot be confused with frames.
- **Flashing the ESP32 over USB while the Pro Mini is connected:** the controller stays silent until it has received a valid frame, but its TX (D1) is still wired to the CH340 path.
  Disconnect D1 (or put a 1 k series resistor in the Pro Mini TX line) while uploading firmware to the ESP32 to be safe. The same applies the other way round: unplug the ESP32 TX wire while uploading to the Pro Mini through its FTDI header (D0/D1 are shared). The ESP32 reset makes the controller fail safe (all relays off) after 3 s.

## Framing

```
{json}*CCCC\n
```

`CCCC` = CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF, no reflection, no final XOR) of the json bytes, 4 upper-case hex digits.
Maximum line length 255 bytes. A line that is not a valid frame is ignored (the controller answers `nack` with `err:"crc"` only if it has heard the ESP32 recently).
Every message has `"v":1`. Keys are matched by name, so unknown extra keys are ignored (forward compatible).

## ESP32 -> controller

| Message | Meaning |
|---|---|
| `{"v":1,"t":"hb","seq":42}` | Heartbeat, every 1 s. The controller answers with its own `hb`. |
| `{"v":1,"id":1,"t":"cmd","op":"hello","fw":"1.1.0","machine":"03"}` | Handshake; repeated every 2 s until acknowledged. |
| `{"v":1,"id":12,"t":"cmd","op":"relay","on":[1,2],"off":[3,4],"ttl":10}` | Switch channels. `on` needs `ttl` (1..7200 s): the relay switches itself off after that time unless refreshed with a new command. `on` and `off` may not share a channel. Commands set states, they do not toggle, so a retry is harmless. |
| `{"v":1,"id":13,"t":"cmd","op":"alloff"}` | All relays off. |
| `{"v":1,"t":"meter","n":1}` | Ask for the readings of one power meter: `n` 1 = washer, 2 = dryer. No retries; the kiosk asks again. |
| `{"v":1,"id":17,"t":"cmd","op":"meteraddr","addr":2}` | Give the **one** meter connected to the RS485 line the washer's (1) or dryer's (2) Modbus address. Refused with `two_meters` while both addresses answer. The `ack` means it was sent; the next readings show the result. |
| `{"v":1,"id":14,"t":"cmd","op":"status"}` | Ask for the current state. |
| `{"v":1,"t":"ping","n":3}` | Health check: the controller echoes it as `pong` with the same `n`. The ESP32 sends 10 and measures the round-trip time (ESP32 -> controller direction). |
| `{"v":1,"t":"pong","n":3}` | Answer to a controller `ping` (self-test below). |
| `{"v":1,"id":15,"t":"cmd","op":"selftest","n":10}` | "Ping me `n` times" (1..20): the controller -> ESP32 half of the health check. |
| `{"v":1,"id":16,"t":"cmd","op":"health"}` | Ask for the controller's counters and sensors. |

Commands carry an `id`; the ESP32 waits 300 ms for the reply and retries up to 3 times.

## controller -> ESP32

| Message | Meaning |
|---|---|
| `{"v":1,"t":"hb","seq":42,"mask":3,"up":120}` | Reply to every heartbeat: relay bitmask (bit0 = channel 1) and controller uptime in seconds. If `up` goes backwards the controller rebooted. |
| `{"v":1,"t":"ack","id":1,"ok":1,"mask":0,"up":5,"fw":"0.3.0","relays":4}` | Command done (`fw`, `relays`, `rst` (reset cause: `power` (power-on or brown-out), `pin` (reset button), `iwdg` (watchdog), `soft`, `wwdg`, `other`; the Pro Mini reports `power`, `pin`, `iwdg` and `other`) and `bad` (frames rejected for a bad CRC since boot) only in the `hello` reply). |
| `{"v":1,"t":"pong","n":3}` | Answer to an ESP32 `ping`. |
| `{"v":1,"t":"meter","n":1,"live":1,"dv":2304,"ma":12480,"dw":28450,"wh":1234567,"dhz":500,"pf":98}` | Latest readings of that meter: voltage (0.1 V), current (mA), active power (0.1 W), energy total kept by the meter (Wh), frequency (0.1 Hz), power factor (0.01). `{"v":1,"t":"meter","n":1,"live":0}` when it does not answer. |
| `{"v":1,"t":"ping","n":3}` | Sent by the controller during a self-test, 100 ms apart; the ESP32 answers with `pong`. |
| `{"v":1,"t":"evt","e":"selftest","n":10,"ok":10,"rtt":12,"max":15}` | End of a self-test: pings sent, answered, average and maximum round-trip time in ms (sent 0.8 s after the last ping at the latest). |
| `{"v":1,"t":"ack","id":16,"ok":1,...,"rx":4210,"tx":4388,"bad":0,"rst":"power","vdd":0,"temp":0}` | Reply to `health`: valid frames received, frames sent, frames rejected (bad CRC) since boot, last reset cause, and optional sensors (`vdd` in mV, `temp` in C; 0 = not available, as in the current firmware). |
| `{"v":1,"t":"nack","id":13,"err":"bad_ch"}` | Command refused. `err`: `crc`, `bad_ch`, `ttl`, `conflict`, `args`, `op`, `id`, `type`, `two_meters`. |
| `{"v":1,"t":"evt","e":"relay","ch":1,"on":0,"why":"ttl","mask":0}` | A relay changed by itself (safety timer). |
| `{"v":1,"t":"evt","e":"failsafe","why":"hb_timeout","mask":0}` | The heartbeat was lost, all relays were switched off (sent when the ESP32 is heard again). |

## Example frames (checksums verified by `promini-relay/test/test_controller.py`)

```
{"v":1,"id":1,"t":"cmd","op":"hello","fw":"1.1.0","machine":"03"}*F787
{"v":1,"id":12,"t":"cmd","op":"relay","on":[1,2],"off":[3,4],"ttl":10}*EA17
{"v":1,"t":"hb","seq":42}*9ADA
{"v":1,"t":"nack","id":13,"err":"bad_ch"}*356C
```

## Power meters (controller <-> PZEM)

Two PZEM-014 / PZEM-016 on one RS485 line, Modbus-RTU, 9600 8N1: washer at address 1, dryer at address 2. The controller reads input registers 0-9 (function `0x04`) from one meter every 500 ms, so each is read once a second; a meter that misses three polls in a row is reported as `live:0`. `meteraddr` writes holding register 2 (function `0x06`) through the general address `0xF8`, which any connected meter answers. Code: `promini-relay/src/pzem.h`.

## Controller safety rules

1. All relays are off at power-up and after any reset (independent watchdog included).
2. No valid frame for **3 s** -> all relays off (`failsafe`).
3. Every `on` has a mandatory time limit (`ttl`).
4. The controller only transmits as a reply, or within 10 s after it last heard the ESP32 (so it stays quiet while the ESP32 is flashed).
5. Reserved for later: interlocks (relays that must never or always be closed together), per-group maximum on-times, input events (door, water level, emergency stop). The relay roles and phase sequences are decided by the ESP32 and will be added later.

## ESP32 behaviour

- `RelayLink` (`esp32-kiosk/src/relay_link.cpp`) sends the heartbeat and the hello handshake, retries commands and tracks `up` (a valid frame within 3 s), `helloOk`, the controller firmware, the relay mask and the controller uptime.
- Settings -> **Tes relay** switches each of the 4 relays by hand (20 s safety timer, refreshed while the page is open; everything goes off when you leave the page), shows both meters and sets a meter's address. The Info card shows the controller status.

## Testing

- `python3 promini-relay/test/test_controller.py` - relay controller protocol core on the host (handshake, ttl, failsafe, error cases, silence rules).
- `tests/run_host_tests.sh` - runs the controller test above and `tests/integration/link_test.cpp`: the real ESP32 link code against the real controller core, with lost frames, a silent link, a frozen ESP32 and a controller reboot.
- `tools/relay_sim.py` - pretends to be the relay controller on a serial port (e.g. over the ESP32 USB cable) to test the ESP32 firmware before the real board is wired.
- Build the controller firmware: `cd promini-relay && pio run` (upload through a USB-serial adapter at the board's voltage: `pio run -t upload`).

## Health check (both directions)

The kiosk's *Pengaturan > Kesehatan relay* page (and `rlHealthStart()` in `relay_link.cpp`) runs:

1. **ESP32 -> controller**: 10 `ping`s, 100 ms apart; each answered `pong` counts, round-trip time is measured with `micros()`.
2. **controller -> ESP32**: `selftest` command; the controller sends 10 `ping`s to the ESP32, counts the `pong`s and reports them in an `evt` `selftest`.
3. **Report**: the `health` command returns the controller's own counters.

Verdict: *sehat* when every ping is answered, no CRC errors and the controller did not restart because of its watchdog; *perhatian* for a few lost pings / CRC errors or a watchdog restart; *gangguan* when the controller does not answer or most pings are lost. Host-tested in `promini-relay/test/test_controller.py` and `tests/integration/link_test.cpp`.
