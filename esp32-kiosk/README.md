# Nirmala - ESP32 kiosk firmware

> Part of the [washable monorepo](../README.md) (this folder = `esp32-kiosk/`; the relay controller is in [`../promini-relay/`](../promini-relay/)).

Touch-screen kiosk firmware for the **ESP32-3248S035** (3.5" 320x480 ST7796 display, GT911 capacitive touch, on-board RGB LED).
Customers pick a wash or dry program, pay with **QRIS**, and watch an animated progress screen while the machine runs.
Owners configure the kiosk from the touch screen or from a PC browser, and the firmware updates itself over the internet (OTA).

The UI is in Indonesian (English selectable) and follows the Nirmala design (navy `#0A2E3E`, aqua `#5CE0D4`, warm `#FFC857`, ok green `#3BDB7F`, Fredoka + Nunito fonts), in portrait. The first page is an animated opening (a drop falls, blooms into the logo, "nirmala" is written on, then the Cuci > Bayar > Beres steps loop; with no touch for 5 s it fades out and replays), and every page change is an aqua "flood" from the finger. Both live in `src/nirmala_ui.h`; the logo bitmaps and wordmark data in `src/brand.c` are generated from the logo by `python3 tools/brand/gen_brand.py` (do not edit by hand).

## The board

[CYD ESP32-3248S035](https://www.espboards.dev/esp32/cyd-esp32-3248s035/) ("Cheap Yellow Display", Sunton): ESP32-WROOM-32 (4 MB flash), 3.5" 320x480 ST7796 display, GT911 capacitive touch, on-board RGB LED, micro-SD, speaker, Micro-USB + USB-C.
Full pinout and datasheet: [espboards.dev](https://www.espboards.dev/esp32/cyd-esp32-3248s035/).

![CYD ESP32-3248S035 connectors (image: espboards.dev)](https://cdn.espboards.net/boards/cyd-esp32-3248s035/pinout-1356.png)

The kiosk uses the **P1 serial connector** (4P 1.25 mm: VIN, IO1/TX, IO3/RX, GND) to talk to the relay controller, see [Wiring](#wiring-to-the-relay-controller).

## Screenshots

Every page of the kiosk (320x480 portrait). They are rendered on a PC from the **real UI code** of `src/main.cpp` with LVGL (`tools/sim/screenshots.sh`), with sample data, so they match what the board draws; regenerate them after any UI change.

<table>
<tr><td align="center"><img src="../docs/img/screens/idle.png" width="150"><br><sub>Idle</sub></td><td align="center"><img src="../docs/img/screens/idle-running.png" width="150"><br><sub>Idle, machines running</sub></td><td align="center"><img src="../docs/img/screens/service.png" width="150"><br><sub>Choose service</sub></td><td align="center"><img src="../docs/img/screens/service-busy.png" width="150"><br><sub>Service, machines in use</sub></td><td align="center"><img src="../docs/img/screens/member-ask.png" width="150"><br><sub>Member?</sub></td></tr>
<tr><td align="center"><img src="../docs/img/screens/member-phone.png" width="150"><br><sub>Phone number</sub></td><td align="center"><img src="../docs/img/screens/member-check.png" width="150"><br><sub>Checking member</sub></td><td align="center"><img src="../docs/img/screens/member-otp.png" width="150"><br><sub>WhatsApp code</sub></td><td align="center"><img src="../docs/img/screens/member-home.png" width="150"><br><sub>Member home</sub></td><td align="center"><img src="../docs/img/screens/cycle-wash.png" width="150"><br><sub>Wash programs</sub></td></tr>
<tr><td align="center"><img src="../docs/img/screens/cycle-dry.png" width="150"><br><sub>Dry programs</sub></td><td align="center"><img src="../docs/img/screens/pay.png" width="150"><br><sub>QRIS payment</sub></td><td align="center"><img src="../docs/img/screens/success.png" width="150"><br><sub>Payment success</sub></td><td align="center"><img src="../docs/img/screens/run-wash.png" width="150"><br><sub>Washing</sub></td><td align="center"><img src="../docs/img/screens/run-dry.png" width="150"><br><sub>Drying</sub></td></tr>
<tr><td align="center"><img src="../docs/img/screens/done.png" width="150"><br><sub>Cycle done</sub></td><td align="center"><img src="../docs/img/screens/pin.png" width="150"><br><sub>Admin PIN</sub></td><td align="center"><img src="../docs/img/screens/settings.png" width="150"><br><sub>Settings</sub></td><td align="center"><img src="../docs/img/screens/wifi.png" width="150"><br><sub>Wi-Fi</sub></td><td align="center"><img src="../docs/img/screens/web.png" width="150"><br><sub>Form web (QR + address)</sub></td></tr>
<tr><td align="center"><img src="../docs/img/screens/health-ok.png" width="150"><br><sub>Relay health: healthy</sub></td><td align="center"><img src="../docs/img/screens/health-warn.png" width="150"><br><sub>Relay health: attention</sub></td><td align="center"><img src="../docs/img/screens/info.png" width="150"><br><sub>Device info (top)</sub></td><td align="center"><img src="../docs/img/screens/info-3.png" width="150"><br><sub>Device info (controller, cycles)</sub></td><td align="center"><img src="../docs/img/screens/ota.png" width="150"><br><sub>Firmware update</sub></td></tr>
</table>

### English

The same pages in English (the **EN** button on the first page):

<table>
<tr><td align="center"><img src="../docs/img/screens-en/idle.png" width="150"><br><sub>Idle</sub></td><td align="center"><img src="../docs/img/screens-en/service.png" width="150"><br><sub>Choose service</sub></td><td align="center"><img src="../docs/img/screens-en/cycle-wash.png" width="150"><br><sub>Wash programs</sub></td><td align="center"><img src="../docs/img/screens-en/pay.png" width="150"><br><sub>QRIS payment</sub></td><td align="center"><img src="../docs/img/screens-en/run-wash.png" width="150"><br><sub>Washing</sub></td></tr>
<tr><td align="center"><img src="../docs/img/screens-en/member-ask.png" width="150"><br><sub>Member?</sub></td><td align="center"><img src="../docs/img/screens-en/member-home.png" width="150"><br><sub>Member home</sub></td><td align="center"><img src="../docs/img/screens-en/settings.png" width="150"><br><sub>Settings</sub></td><td align="center"><img src="../docs/img/screens-en/info.png" width="150"><br><sub>Device info</sub></td><td align="center"><img src="../docs/img/screens-en/health-ok.png" width="150"><br><sub>Relay health</sub></td></tr>
</table>

## Features

- **First page**: only the "Sentuh untuk mulai" button continues (touching elsewhere does nothing). The header row holds the **ID | EN** toggle, an **"i" information button** (public page with the machine name, operator, Wi-Fi state, firmware version and a three-step how-to; the "i" is green when Wi-Fi is connected, orange when not) and the settings gear.
- **Two languages**: an **ID | EN** toggle on the first page switches the whole kiosk (all pages, the PC web form and update messages) between Indonesian and English; the choice is saved and survives updates. All texts are in one table (`src/i18n.cpp`, `tr("indonesian text")` returns the English text); to add a language, add a column there.
- **Customer flow**: Idle -> choose service (Cuci / Keringkan) -> member? -> choose program -> pay with QRIS -> payment success -> washing / drying -> cycle done.
- **Wash and dry programs** with price and duration (Hemat / Reguler / Intensif, Hangat / Standar / Kering total). The lists are runtime data (`svcOpts`, up to 4 per machine, set with `optsSet`), so the backend `GET /config` `programs` can replace the built-in defaults; the page lays out any count from 1 to 4. Tapping a program goes straight to the QRIS payment.
- **Both machines at once**: the service page shows a countdown badge on every machine that is running (or "Selesai · ambil"), the other machine can be ordered while the first one runs, and the progress page has a back arrow to the service page.
- **QRIS payment page** with a real, scannable QR drawn as crisp vector modules from the QRIS payload, a 5-minute timer and a **demo "anggap sudah dibayar" button**.
- **Membership** (demo data, see below): phone number, WhatsApp code, points, coupons and vouchers.
- **Animated UI on every page** (bubbles, waves, tumbling drum, heat, confetti), tuned to run smoothly (20-65 refreshes/s measured on the device).
- **Admin settings** behind a 6-digit PIN: Wi-Fi, PIN, brightness, demo mode, device info, factory reset, restart.
- **Settings rows** (each opens its own page): Wi-Fi, **Form web** (QR code and address), PIN, **Kesehatan relay**, relay test, brightness, demo mode, factory reset, restart, **Info perangkat**.
- **PC web form** (`http://nirmala-<id>.local`) for owner, owner ID, machine ID, API URL, API key and OTA URL.
- **Automatic OTA updates** from GitHub Releases, with SHA-256 check and rollback.
- **RGB status LED** (see colour code).
- **Relay controller link** to an Arduino Pro Mini over serial JSON (4 relays: 2 wash, 2 dry, and two power meters), with an installer **Tes relay** page. See [Relay controller](#relay-controller-arduino-pro-mini).
- **Settings survive updates**: stored in NVS plus a checksummed mirror in flash.

## Process flow

```mermaid
flowchart TD
  I([Idle]) -- touch --> S[Choose service<br/>Cuci / Keringkan]
  S -- machine already running --> R
  S --> M{Member?}
  M -- not yet --> A[Ask member] -- no --> C
  A -- yes --> P1[Phone] --> P2[Checking] --> P3[WhatsApp code] --> MH[Member home<br/>points, coupons] --> C
  M -- yes --> C[Choose program<br/>price, minutes]
  C -- tap a program --> Q[Pay with QRIS<br/>5 min timer]
  Q -- timeout --> I
  Q -- paid --> OK[Payment success]
  OK -- after 5 s --> J[[Start cycle job]]
  J --> R[Progress screen<br/>Mencuci / Membilas / Memeras]
  R -- timer ends --> D[Cycle done]
  D -- Lanjut keringkan --> C
  D -- Selesai --> I
  I -. gear .-> PIN[Admin PIN] --> ST[Settings<br/>Wi-Fi, PIN, brightness, info, relay test]
```

### Wash and dry run in parallel with the kiosk

A paid cycle is a **background job** (one for the wash machine, one for the dryer), independent of whatever page is on screen:

```mermaid
flowchart LR
  subgraph Engine[Job engine - 100 ms tick, runs before any UI logic]
    direction TB
    F([free]) -- payment confirmed --> RUN([running<br/>relays ON])
    RUN -- duration elapsed --> DN([finished<br/>relays OFF, LED flash])
    DN -- clothes collected or 30 min --> F
  end
  subgraph UI[Kiosk UI]
    direction TB
    U1[Idle: pill per machine<br/>'Cuci 12:30' / 'Kering selesai'] 
    U2[Service: badge on a busy card]
    U3[Progress screen = a view of the job]
  end
  RUN -.-> U1
  RUN -.-> U2
  U1 & U2 -- tap --> U3
  RUN -. blocks .-> OTA[Firmware update]
```

- While the wash runs, a customer can pay for and start drying, use membership, or the owner can open settings. Leaving the progress screen never stops a cycle.
- Tapping a busy machine's card (or its pill on the first page) opens its progress; a finished one opens "Cucian sudah bersih".
- The LED stays yellow while any job runs. OTA installs are refused while a job runs.

Pages switch with the aqua flood (only the part of the screen that changes is redrawn; the new page is built while the water covers the screen), and each screen is built on entry and deleted on exit so only the visible page animates.

## RGB status LED colour code

The LED shows what the machine is doing. Higher rows win over lower ones.

| Situation | LED |
|---|---|
| Firmware update downloading | **blue**, pulsing |
| Error (payment timeout, wrong PIN, wrong member code, update failed) | **red**, 3 or 2 quick flashes |
| Payment received | **green**, 3 quick flashes |
| Cycle finished | **green**, 5 quick flashes |
| Wash / dry running, Wi-Fi connected | **yellow**, solid |
| Wash / dry running, Wi-Fi lost | **yellow / red** alternating |
| Waiting for QRIS payment | **yellow**, slow blink (yellow / red alternating if Wi-Fi lost) |
| Checking member / entering member code | **yellow**, fast blink |
| Admin pages (PIN, settings, Wi-Fi, editor) | **purple**, solid |
| Wi-Fi connecting (first 20 s after boot or after changing Wi-Fi) | **blue**, blinking |
| Wi-Fi connected and ready to process | **green**, solid |
| Wi-Fi lost and nothing running | **red**, solid |

At boot the LED shows red, green, blue once as a self-test. The LED is assumed to be on **GPIO 4 (red), 16 (green), 17 (blue), active-low**;
change `LED_R_PIN`, `LED_G_PIN`, `LED_B_PIN`, `LED_ACTIVE_LOW` and `LED_LEVEL` (brightness) at the top of the LED section in `src/main.cpp` if your board differs.

## Admin and configuration

- **Settings**: tap the gear on the first page and enter the admin PIN. The default PIN is **`123456`** (exactly 6 digits). Change it right away.
- **Wi-Fi**: scan, pick a network, type the password on the on-screen keyboard; "Lupakan" forgets the network.
- **PC web form**: while an admin page is open the kiosk serves a form on your network. Settings shows the addresses (`http://nirmala-<id>.local` and the IP).
  Login is user `admin` and the admin PIN as password; it locks for 60 s after 5 wrong logins. Fields: Pemilik, ID pemilik, ID mesin, Server API (URL), Kunci API (never shown again; empty keeps the stored key), URL manifest OTA.
  It is plain HTTP, so use it on a trusted network.
- **Info perangkat** (a row in Settings) opens its own scrolling page with cards for owner and machine (owner, owner ID, machine ID, API URL and key), network (Wi-Fi, status and signal, IP, MAC, web form address), firmware (version, update status, **date and time of the last OTA update** in WIB, build time, running partition, OTA URL), the relay controller (link, last restart reason, frame counters, relay mask), the two cycles (remaining time) and the system (uptime, free RAM, demo mode, brightness). The API URL and key stay hidden until you tap "Tampilkan data sensitif" and enter the PIN (visible for 30 s).
- **Demo mode** (Settings): 1 second per "minute" so cycles finish quickly. Turn it off for real durations.
- **Brightness**, **Reset pabrik** (double-tap to confirm) and **Mulai ulang** are in Settings too.
- Idle timeouts: customer pages return to the first page after 60 s, admin pages after 3 min.

## Membership (demo)

The member pages are implemented with **sample data**: any number is "found" as *Budi S. (Member Silver)*, the WhatsApp code is always `123456` (shown on screen as "Demo: 123456"), and points / coupons are kept in RAM only.
On the phone page the **"Demo: masuk"** button fills a sample number and runs the whole flow. Using a coupon or voucher does not change the price yet.
To make it real, replace the lookup, code check and points/coupon handling in the `MEMBERSHIP` section of `src/main.cpp` with calls to your backend (`cfg.apiUrl` + `cfg.apiKey`).

## Over-the-air updates

- The kiosk polls `manifest.json` from a GitHub release over **HTTPS** (certificate bundle embedded in `data/cert/`), about 2 minutes after boot and then every 6 hours, with back-off on failures.
- An update is installed **only** when the kiosk is on the first page, untouched for 5 minutes, inside the night window (01:00-05:00 WIB, needs NTP time), with enough free memory. Relays are switched off first.
- It downloads `firmware.bin` (same folder as the manifest), checks size and **SHA-256**, writes the other OTA slot and reboots.
- A new image that fails to start 3 times is **rolled back** to the previous one.
- Settings (NVS) are never touched by OTA; before each update they are written, read back and verified, and a checksummed copy lives in the SPIFFS partition (`/cfg.bak`) and is restored automatically if NVS is ever empty.
- The repository must be **public** (or the device needs a token) for the kiosks to download releases. Set the manifest URL in the web form:
  `https://github.com/<owner>/<repo>/releases/latest/download/manifest.json` (or set `OTA_DEFAULT_URL` in `src/ota.h`). Empty = updates off.
  Alternatively use the self-hosted server in [`../ota-server`](../ota-server/README.md) (with its dashboard in [`../ota-dashboard`](../ota-dashboard/README.md)): the URL is then `https://<your-tunnel-host>/ota/manifest.json`.
  **Fleet mode:** when the URL ends in `/ota/manifest.json` (the self-hosted server), the kiosk also sends `X-Device-Id` (factory MAC), `X-Machine-Id` and `X-FW-Version` headers with every OTA request and a **heartbeat** (`POST .../ota/heartbeat`, every 5 minutes, about 300 bytes of JSON: firmware, uptime, free heap, Wi-Fi RSSI, reset reason, controller link, running cycles, current screen, OTA state). The server then offers firmware only to the nodes an admin picked, and the dashboard shows each node's health. No headers or heartbeats are sent to GitHub or any other URL. Needs firmware 1.3.0+; kiosks on older firmware must be flashed once over USB to join the fleet.
- Not implemented yet: **firmware signing**. Add an ECDSA signature check before using this on machines in the field.

### Publishing a release

```bash
git tag v1.2.0 && git push origin v1.2.0
```

The workflow `.github/workflows/esp32-release.yml` (tags `v*`) builds this folder and attaches `firmware.bin` and `manifest.json` to the release.
Locally, from the repo root: `python3 tools/release.py 1.2.0 --min-version 1.1.0` writes both files to `dist/`.
Only `v*` tags are kiosk releases: other firmware (e.g. `relay-v*`) must never become the repository's *latest* release, or the kiosks' OTA URL would point at it (the relay controller workflow publishes with `--latest=false`).
`src/version.h` holds `FW_VERSION` (the release script and CI rewrite it).

## Build and flash

**From the browser:** the [firmware flasher](https://dviviantoro.github.io/washable-node/) installs the kiosk firmware over USB from Chrome or Edge. Unplug the controller's wire from IO3 (RX0) first, and leave *Erase device* unticked to keep the saved settings.

**With [PlatformIO](https://platformio.org/):** run these in `esp32-kiosk/` (or use `pio run -d esp32-kiosk` from the repo root). The platform is pinned (`espressif32@6.12.0`) so every OTA build uses the same core.

```bash
pio run                        # build
pio run -t upload              # flash over USB
pio device monitor             # serial log, 57600 baud
```

- The partition table (`min_spiffs.csv`: two 1.9 MB OTA slots + 128 KB SPIFFS) is required for OTA. Changing from another table needs **one USB flash**; do **not** erase flash if you want to keep the saved settings.
- If upload fails at 921600 baud, the config already uses 460800.
- If the screen shows noise, lower `SPI_FREQUENCY` from 80 MHz to 40 MHz in `platformio.ini`; if colours are inverted try `TFT_INVERSION_ON`.
- If touches land in the wrong place, adjust `TOUCH_SWAP_XY`, `TOUCH_INVERT_X`, `TOUCH_INVERT_Y` in `src/main.cpp`.

## Hardware pins

| Function | Pins |
|---|---|
| Display (ST7796, SPI) | MOSI 13, MISO 12, SCLK 14, CS 15, DC 2, backlight 27 (PWM, used for brightness and the start-up fade) |
| Touch (GT911, I2C 0x5D) | SDA 33, SCL 32, INT 21, RST 25 |
| RGB LED | R 4, G 16, B 17 (active-low) |
| Relay controller (Pro Mini serial link) | GPIO1 (TX0) -> Pro Mini D0 (RXI), GPIO3 (RX0) <- Pro Mini D1 (TXO), GND; 57600 8N1 (shared with the USB console, see below) |
| Direct relay pins (legacy) | `RELAY_WASH_PIN` / `RELAY_DRY_PIN` in `src/main.cpp`, disabled (-1); GPIO 21/25/32/33 belong to touch |

## Relay controller (Arduino Pro Mini)

The ESP32 sends JSON lines (`{...}*CRC16`) over UART0 (GPIO1/GPIO3) to an **Arduino Pro Mini** ([ATmega328P](../promini-relay/README.md), hardware UART on D0/D1) that switches 4 relays
(1-2 wash machine, 3-4 dryer) and reads two PZEM power meters over RS485. The ESP32 decides what to switch and when; the controller enforces safety (all off at boot, every `on` has a time limit,
all off if the heartbeat stops for 3 s). Full protocol: [docs/relay-protocol.md](../docs/relay-protocol.md).

### Wiring to the relay controller

![System wiring](../docs/img/wiring.svg)

| ESP32-3248S035 (P1 connector) | Arduino Pro Mini | Note |
|---|---|---|
| IO1 / TX0 | D0 (RXI) | 3.3 V, 57600 8N1 |
| IO3 / RX0 | D1 (TXO) | 3.3 V; a 5 V Pro Mini needs a [divider](../promini-relay/README.md#the-board) |
| GND | GND | common ground, required |
| VIN (5 V) | RAW | one shared 5 V supply |

GPIO1/3 are the USB console too: log text on the wire is ignored by the controller, and while uploading ESP32 firmware over USB disconnect the TX wire (or use a 1 k series resistor).
The Pro Mini pin-to-relay mapping is in the [controller README](../promini-relay/README.md). The link runs at 57600 baud (an 8 MHz AVR cannot make 115200 accurately), so the ESP32 serial monitor also uses 57600.

### Communication

```mermaid
sequenceDiagram
  participant K as ESP32 kiosk
  participant S as Pro Mini controller
  Note over S: boot: all relays OFF, silent until it hears a frame
  K->>S: cmd hello (fw, machine id)
  S-->>K: ack (fw, relays=4)
  loop every 1 s
    K->>S: hb (seq)
    S-->>K: hb (seq, relay mask, uptime)
  end
  K->>S: cmd relay on=[1,2] off=[3,4] ttl=10
  S-->>K: ack (new relay mask)
  Note over S: ttl runs out: relay switches OFF by itself, evt relay why=ttl
  K--xS: link lost (no frame for 3 s)
  Note over S: failsafe: ALL relays OFF, evt failsafe sent when the link returns
```

Frame format: `{json}*CRC16\n` (CRC-16/CCITT-FALSE), for example `{"v":1,"t":"hb","seq":42}*9ADA`. Details and error codes: [docs/relay-protocol.md](../docs/relay-protocol.md).

- **Health check**: Settings -> *Kesehatan relay* runs a check in both directions (10 pings ESP32 -> controller with round-trip time, then the controller pings the ESP32 10 times, then the controller reports its counters and last restart reason) and shows one verdict (SEHAT / PERHATIAN / GANGGUAN) plus a checklist. Protocol: [docs/relay-protocol.md](../docs/relay-protocol.md#health-check-both-directions). `tools/relay_sim.py` answers it too.
- **Status**: Settings -> *Tes relay* (6th row) shows the link state and lets the installer switch each of the 4 relays (20 s safety timer; everything off when you leave the page). It also shows voltage, current, power and energy of the washer and dryer [meters](../promini-relay/README.md#power-meters), and sets a meter's address. The Info card shows "Kontroler relay: terhubung (fw ...)".
- **Cycles drive the relays**: each cycle keeps its channels on through the controller (re-asserted every 5 s with a 20 s safety `ttl`), the cycle clock pauses while the controller does not confirm them, a running cycle survives a restart, and the program list is dimmed ("Mesin belum siap") while the controller is offline (not in demo mode). A wash closes relays 1 and 2 and a dry closes relays 3 and 4 for the whole cycle (`WASH_PHASES` / `DRY_PHASES` in `main.cpp`); see [docs/production-readiness.md](../docs/production-readiness.md).
- **Controller firmware**: [`promini-relay/`](../promini-relay/) (PlatformIO, atmelavr, Arduino Pro Mini at 8 or 16 MHz). Relay 1-4 = `A0`, `A1`, `D7`, `D6`, closed when HIGH; RS485 on `D8`/`D9`. Build `cd promini-relay && pio run`, upload through a USB-serial adapter with `pio run -t upload` (16 MHz; `-e promini_8mhz` for an 8 MHz board). Kiosk 1.2.0 needs controller 0.3.0 or newer: flash both.
- **Tests without hardware**: `tests/run_host_tests.sh` from the repo root (controller logic, and this firmware's link code against the controller core), and `tools/relay_sim.py` (pretends to be the controller over the ESP32 USB cable).

## Serial debug keys (57600 baud)

**Compiled out by default** (add `-DDEBUG_KEYS=1` to `build_flags` for bench work and remove it before a release); the production build ignores them (noise or a device on the UART must never be able to switch relays or skip the OTA gate). Because the serial port is shared with the relay link, a debug key is a **line starting with `#`** (type `#h` and press Enter; send a newline). Plain keys are ignored.

`0`-`9` jump to a screen (0 idle, 1 service, 2 cycle, 3 pay, 4 success, 5 run, 6 done, 7 PIN, 8 settings, 9 Wi-Fi),
`w` / `d` run a wash / dry cycle, `a` member question, `f` phone, `k` checking, `l` code, `h` member home,
`e` / `p` text / PIN editor, `o` force an OTA check, `O` skip the OTA install gate,
`t` relay test page, `r` toggle relay 1 (10 s), `x` all relays off.
The log also prints refresh rates and LED state changes.

## Project layout

```
esp32-kiosk/
  platformio.ini      board, pinned platform, LVGL / TFT_eSPI flags, partition table
  src/main.cpp        UI, flows, settings, web form, membership, LED
  src/ota.cpp/.h      OTA check, download, verification, rollback guard
  src/relay_link.cpp  serial JSON link to the relay controller
  src/version.h       FW_VERSION (rewritten by tools/release.py / the release workflow)
  src/fonts/          Fredoka + Nunito (OFL) as LVGL fonts
  data/cert/          CA certificate bundle embedded for HTTPS
../shared/relay_proto/  protocol helpers shared with the controller firmware (added with -I in platformio.ini)
../docs/relay-protocol.md  the protocol
../tools/release.py    builds firmware.bin + manifest.json
../tools/relay_sim.py   pretends to be the relay controller on a serial port (for testing)
```

Libraries: LVGL 8.3, TFT_eSPI. Fonts: Fredoka and Nunito (SIL Open Font License).

## Known limitations

- The QR on the pay page is a fixed sample QRIS payload; dynamic QRIS from a payment API is not wired in yet.
- Membership uses demo data (see above).
- OTA images are not signed yet.
- The firmware uses about 88% of a 1.9 MB OTA slot, so keep an eye on size when adding features.

## Animation performance

Measured on the board (frames per second of the UI, before -> after): idle 16 -> 41, service 23 -> 58, pay 21 -> 44, success 22 -> 40, washing 17 -> 36, drying 22 -> 48, done 25 -> 45.
The display transfer was never the bottleneck (DMA); the CPU time in LVGL's software renderer was. What changed:

- LVGL's hot drawing code runs from **IRAM** (`LV_ATTRIBUTE_FAST_MEM=IRAM_ATTR`) and the flash runs in **QIO** mode (`platformio.ini`).
- The display flush keeps the SPI transaction open and overlaps the DMA transfer with rendering of the next strip.
- **Waves** are drawn by one custom draw callback (a two-harmonic sine surface, only a thin crest band is redrawn) instead of a row of moving circles.
- Bubbles, foam and heat bars skip updates when their integer position did not change and change their opacity in 16 steps instead of every frame, because every style change or move invalidates areas and costs a full object-tree walk.
- Render strips are 40 lines (DMA heap) instead of 24.

The log prints `frames/s`, render time per frame (`handler`) and the DMA wait every 2 s. `tools/sim/screenshots.sh bench` renders the same screens on a PC (relative profiling with `sample`/`perf`).
Layout check: `tools/sim/screenshots.sh` renders every page in **both languages** (`docs/img/screens/` and `docs/img/screens-en/`) and runs a **layout linter** over each (in English it also flags leftover Indonesian words) (text crossing a card edge, text beyond the screen, truncated or overlapping text, text covered by another object) and prints `LINT total: 0` when clean.
