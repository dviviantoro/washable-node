# washable

Firmware monorepo for the **washable** self-service laundry kiosk: a touch-screen ESP32 kiosk (UI, QRIS payment, membership, OTA updates)
and an Arduino Pro Mini controller that switches the relays of the wash machine and the dryer.

```
esp32-kiosk/   ESP32-3248S035 kiosk firmware      (PlatformIO, Arduino, LVGL)       -> esp32-kiosk/README.md
promini-relay/ Arduino Pro Mini relay controller   (PlatformIO, atmelavr)              -> promini-relay/README.md
shared/        code used by both firmwares        (relay_proto: CRC, framing, JSON field helpers)
web-flasher/   page that flashes both boards      (static, published to GitHub Pages)   -> web-flasher/README.md
tests/         host tests that span both projects (run_host_tests.sh, integration/)
docs/          relay-protocol.md                  the ESP32 <-> relay controller serial JSON protocol
docs/img/      screenshots (screens = kiosk, dashboard = OTA dashboard: every page) and wiring / pinout drawings
ota-server/    self-hosted OTA backend            (Node + SQLite, serves manifest.json / firmware.bin) -> ota-server/README.md
ota-dashboard/ admin UI for it                    (Next.js, deployed on Vercel)      -> ota-dashboard/README.md
tools/         release.py (kiosk release builder), build_flasher.py (web flasher), relay_sim.py (relay controller simulator), dashboard-shots/ (regenerates the dashboard screenshots),
               sim/ (renders the kiosk screens on a PC), diagrams/ (generates the SVG drawings)
.github/       CI (build + tests), the release workflows and the web flasher publish
washable.code-workspace   VS Code multi-root workspace (one PlatformIO project per folder)
```

```
 ┌─────────────────────┐ UART0 57600, JSON lines + CRC16  ┌──────────────────────────┐
 │  ESP32-3248S035     │ GPIO1 TX ──────────────────> D0  │  Arduino Pro Mini        │── 4 relays: 1-2 wash, 3-4 dry
 │  kiosk (esp32-kiosk)│ GPIO3 RX <────────────────── D1  │  8 or 16 MHz             │── RS485: 2 PZEM power meters
 └─────────────────────┘                                  └──────────────────────────┘
```

<p align="center">
<img src="docs/img/screens/idle.png" width="150"> <img src="docs/img/screens/service.png" width="150"> <img src="docs/img/screens/pay.png" width="150"> <img src="docs/img/screens/run-wash.png" width="150"> <img src="docs/img/screens/done.png" width="150">
</p>

All pages, wiring and flows: [esp32-kiosk/README.md](esp32-kiosk/README.md) (kiosk, screenshots, serial link) and [promini-relay/README.md](promini-relay/README.md) (board pinout, relay wiring, controller flow).

## Flash from the browser

**<https://dviviantoro.github.io/washable-node/>** writes both boards from Chrome or Edge on a computer: no PlatformIO, no server, no login.

| Board | You need | On the page |
|---|---|---|
| Kiosk (ESP32-3248S035) | USB data cable | *Install kiosk firmware*. Leave *Erase device* unticked to keep Wi-Fi, PIN and settings. |
| Relay controller (Pro Mini) | USB-serial adapter on the 6-pin header, at the board's voltage | Choose frequency and voltage, then *Flash relay driver* |

After flashing, the relay controller's card can also [switch each relay](web-flasher/README.md#test-the-relays) to check the wiring.

The page is rebuilt from `master` whenever a push changes the firmware or the page, so it flashes the newest code, not a tagged release.
One-time setup (switching GitHub Pages on) and local preview: [web-flasher/README.md](web-flasher/README.md).

## Quick start

```bash
# kiosk firmware
pio run -d esp32-kiosk                  # build
pio run -d esp32-kiosk -t upload        # flash over USB

# relay controller firmware
pio run -d promini-relay                 # build (16 MHz; add -e promini_8mhz for an 8 MHz board)
pio run -d promini-relay -t upload       # upload through a USB-serial adapter at the board's voltage

# tests (no hardware needed)
./tests/run_host_tests.sh               # relay controller core + ESP32 link
tools/sim/screenshots.sh test           # kiosk cycle / relay logic (needs one pio run first)
node --test web-flasher/test/*.test.mjs           # the browser's Pro Mini uploader and relay tester

# web flasher
python3 tools/build_flasher.py          # build both firmwares and the page into _site/
```

Regenerate the screenshots after a UI change with `tools/sim/screenshots.sh` (needs one `pio run -d esp32-kiosk` first for the LVGL sources) and the drawings with `python3 tools/diagrams/gen_diagrams.py`.

Open `washable.code-workspace` in VS Code so the PlatformIO extension sees each project (a PlatformIO project is a folder with a `platformio.ini`).

Production review, safety model and open items before field use: [docs/production-readiness.md](docs/production-readiness.md).
The serial `#x` debug keys are compiled out of the firmware; for bench work only, add `-DDEBUG_KEYS=1` to `build_flags` in `esp32-kiosk/platformio.ini` and remove it again before a release.

## Releases and tags

| Tag | What | Workflow |
|---|---|---|
| `v1.2.0` | **Kiosk firmware** release. Attaches `firmware.bin` + `manifest.json`; the kiosks update themselves from `releases/latest/download/manifest.json`. | `.github/workflows/esp32-release.yml` |
| `relay-v0.3.0` | Relay controller firmware (`promini-relay-0.3.0.hex`). Published with `--latest=false` so it can never become the repo's *latest* release. | `.github/workflows/promini-release.yml` |

Keep it that way: the kiosks' OTA URL always resolves to the *latest* release, so only `v*` kiosk releases may be "latest".

**Self-hosted alternative to GitHub:** `ota-server` + `ota-dashboard` serve the same manifest/firmware protocol from your own machine (via a Cloudflare tunnel). The dashboard shows every kiosk (health, firmware, activity), sends a release to **chosen nodes only** (never a broadcast), and has a code editor, a PlatformIO build and a clickable kiosk preview. Point a kiosk's OTA URL at `https://<tunnel-host>/ota/manifest.json` instead of the GitHub URL. Node identity and heartbeats need firmware 1.3.0+ (flash once over USB).

Every push to `master` and every pull request runs `.github/workflows/ci.yml` (host and uploader tests, ESP32 build, both Pro Mini builds).

## Working on the protocol

`shared/relay_proto/relay_proto.h` is the single source of truth for framing, CRC and field parsing; both firmwares and the host tests include it.
Protocol changes go in `docs/relay-protocol.md`, `promini-relay/src/ctrl_core.h` (controller), `esp32-kiosk/src/relay_link.cpp` (kiosk) and are covered by `./tests/run_host_tests.sh`.
