# washable - web flasher

A static page that writes both boards over USB from the browser: **<https://dviviantoro.github.io/washable-node/>**.
It needs Chrome or Edge on a computer (Web Serial). There is no server of your own to run and no login, and nothing is uploaded from your computer.
Part of the [washable monorepo](../README.md).

| Board | How the page writes it |
|---|---|
| Kiosk, ESP32-3248S035 | [ESP Web Tools](https://esphome.github.io/esp-web-tools/): bootloader, partition table, `boot_app0` and the firmware at `0x1000`, `0x8000`, `0xe000`, `0x10000`. The settings area (`0x9000`-`0xDFFF`) is only touched if *Erase device* is ticked. |
| Relay controller, Pro Mini 3.3 V / 8 MHz | `avr-flash.js` talks to the serial bootloader (57600, then 38400 and 115200 baud), checks the chip is an ATmega328P, writes, reads everything back, then asks the firmware for its version. |

The relay controller comes in two builds, **active-low** and **active-high**, to match the relay board. The page makes you choose.

## Publish it (once)

1. On GitHub: **Settings -> Pages -> Build and deployment -> Source: GitHub Actions**.
2. Push to `master`, or run the **web flasher** workflow from the *Actions* tab.

After that, every push to `master` that changes a firmware or this page rebuilds and publishes it (`.github/workflows/web-flasher.yml`).
It publishes only if the host tests and the uploader tests pass.
The page is public, so anyone with the link can download the firmware; do not build secrets into it.

## Try it on your computer

```bash
python3 tools/build_flasher.py        # from the repo root: builds both firmwares and the page into _site/
python3 -m http.server -d _site 8000  # then open http://localhost:8000
```

## Tests

```bash
node --test web-flasher/test/avr-flash.test.mjs    # uploader against a fake serial port and bootloader, no hardware
```

## If flashing fails

| Symptom | Check |
|---|---|
| No serial port in the list | Use a data cable (not charge-only); install the driver of your USB chip (CH340, CP210x or FTDI). Close serial monitors. |
| *No bootloader answered* | TXO to the adapter's RX and RXI to its TX, GND connected, the kiosk wire off RXI. Without a DTR wire, press reset when the page asks. A controller stuck after a [watchdog reset](../promini-relay/README.md#safety-rules) needs its power removed first. |
| Written, but *the driver does not answer* | Is it really the 3.3 V / 8 MHz Pro Mini? A 5 V / 16 MHz board accepts the upload, then runs this firmware twice as fast and talks at the wrong speed. |
| All relays click on at power-up | You flashed the other relay board type. Flash again with the other choice. |

## Files

```
index.html, flasher.css   the page, in the kiosk's colours
app.js                    page logic
avr-flash.js              Pro Mini uploader (STK500v1 over Web Serial), no page code
test/                     node --test
package.json              only tells Node these are ES modules
../tools/build_flasher.py builds the site; fetches ESP Web Tools and the fonts at pinned versions and checksums
```

To update ESP Web Tools or a font, change its version and checksum in `tools/build_flasher.py` (`npm view <package>@<version> dist.integrity`).

The [OTA dashboard](../ota-dashboard/README.md) has its own kiosk-only flasher with committed binaries; this page is separate and builds its own from source.
