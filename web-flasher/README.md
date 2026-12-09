# washable - web flasher

A static page that writes both boards over USB from the browser, and [tests the relays](#test-the-relays): **<https://dviviantoro.github.io/washable-node/>**.
It needs Chrome or Edge on a computer (Web Serial). There is no server of your own to run and no login, and nothing is uploaded from your computer.
Part of the [washable monorepo](../README.md).

| Board | How the page writes it |
|---|---|
| Kiosk, ESP32-3248S035 | [ESP Web Tools](https://esphome.github.io/esp-web-tools/): bootloader, partition table, `boot_app0` and the firmware at `0x1000`, `0x8000`, `0xe000`, `0x10000`. The settings area (`0x9000`-`0xDFFF`) is only touched if *Erase device* is ticked. |
| Relay controller, Pro Mini (8 or 16 MHz) | `avr-flash.js` talks to the serial bootloader (57600, then 38400 and 115200 baud), checks the chip is an ATmega328P, writes, reads everything back, then asks the firmware for its version. |

## Choose the relay driver's board

Before *Flash relay driver* can be pressed, choose the board's **frequency** (marked on its crystal) and **voltage** (usually printed on the back).

- The frequency picks the firmware, `promini/relay-8mhz.hex` or `relay-16mhz.hex`. If it was wrong, the page finds the driver at the other speed, changes the setting and asks you to flash again.
- The voltage changes only what the page tells you to connect: the adapter's voltage, and for a 5 V board the [two resistors](../promini-relay/README.md#the-board) that protect the kiosk.

## Test the relays

The relay driver's card has a tester: press **Connect tester**, then press a relay to close it and again to open it.
It uses the same adapter wires as flashing (kiosk wire off RXI), and the relay board needs its own 5 V supply; if that supply also powers the Pro Mini, leave the adapter's 3V3 wire off.
The relays are real, so keep the machines switched off unless you mean to run them.

The page talks to the firmware the way the kiosk does ([relay protocol](../docs/relay-protocol.md)), so the driver stays in charge:

- a lit tile is what the driver reports, not only what was pressed;
- a relay closed here opens by itself after 60 s;
- **All off** and **Disconnect tester** open everything, and if the page is closed or the cable comes out the driver opens everything within 3 s.

Connecting restarts the board, which also opens all relays. Flashing is blocked while the tester is connected.

## Publish it (once)

1. On GitHub: **Settings -> Pages -> Build and deployment -> Source: GitHub Actions**.
2. Push to `master`, or run the **web flasher** workflow from the *Actions* tab.

After that, every push to `master` that changes a firmware or this page rebuilds and publishes it (`.github/workflows/web-flasher.yml`).
It publishes only if the host tests and the page's own tests pass.
The page is public, so anyone with the link can download the firmware; do not build secrets into it.

## Try it on your computer

```bash
python3 tools/build_flasher.py        # from the repo root: builds both firmwares and the page into _site/
python3 -m http.server -d _site 8000  # then open http://localhost:8000
```

## Tests

```bash
node --test web-flasher/test/*.test.mjs    # from the repo root, no hardware (the relay tester's tests need a C++ compiler)
```

The uploader is tested against a fake bootloader; the relay tester against the controller's own logic (`promini-relay/src`) compiled for your computer.

## If flashing fails

| Symptom | Check |
|---|---|
| No serial port in the list | Use a data cable (not charge-only); install the driver of your USB chip (CH340, CP210x or FTDI). Close serial monitors. |
| *No bootloader answered* | TXO to the adapter's RX and RXI to its TX, GND connected, the kiosk wire off RXI. Without a DTR wire, press reset when the page asks. A controller stuck after a [watchdog reset](../promini-relay/README.md#watchdog) needs its power removed first. |
| *This board runs at ... MHz* | The other frequency was chosen. The page has corrected the setting: press Flash again. |
| Written, but *the driver does not answer* | It was silent at both speeds. Unplug the adapter, plug it in again and flash once more; check that nothing else is wired to D0 or D1. |

## Files

```
index.html, flasher.css   the page, in the kiosk's colours
app.js                    page logic
avr-flash.js              Pro Mini uploader (STK500v1 over Web Serial), no page code
relay-tester.js           switches the relays over the same port, no page code
test/                     node --test
package.json              only tells Node these are ES modules
../tools/build_flasher.py builds the site; fetches ESP Web Tools and the fonts at pinned versions and checksums
```

To update ESP Web Tools or a font, change its version and checksum in `tools/build_flasher.py` (`npm view <package>@<version> dist.integrity`).

The [OTA dashboard](../ota-dashboard/README.md) has its own kiosk-only flasher with committed binaries; this page is separate and builds its own from source.
