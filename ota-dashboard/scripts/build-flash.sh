#!/usr/bin/env bash
# Build the kiosk firmware and publish it for the dashboard's "Flash" tab (browser flashing over USB, Web Serial).
#   ota-dashboard/scripts/build-flash.sh [path-to-pio]
# Needs PlatformIO (default: the pio from ota-server/data/tools/pio-venv). The build runs in a temp copy, so the repo is left clean.
# Optional: LIBDEPS=/path/to/.pio/libdeps reuses already downloaded libraries (hard-linked) instead of fetching them again.
# Output: ota-dashboard/public/flash/{bootloader,partitions,boot_app0,firmware}.bin + manifest.json (read by <esp-web-install-button>).
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
pio="${1:-$root/ota-server/data/tools/pio-venv/bin/pio}"
env_name="esp32-3248s035"
out="$root/ota-dashboard/public/flash"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/shared"
rsync -a --exclude .pio "$root/esp32-kiosk/" "$work/esp32-kiosk/"
rsync -a "$root/shared/relay_proto" "$work/shared/"
if [ -n "${LIBDEPS:-}" ]; then mkdir -p "$work/esp32-kiosk/.pio" && cp -al "$LIBDEPS" "$work/esp32-kiosk/.pio/libdeps"; fi

( cd "$work/esp32-kiosk" && "$pio" run -e "$env_name" )

b="$work/esp32-kiosk/.pio/build/$env_name"
boot_app0="$(find "${PLATFORMIO_CORE_DIR:-$HOME/.platformio}/packages" -path '*framework-arduinoespressif32*/tools/partitions/boot_app0.bin' | head -1)"
[ -f "$b/bootloader.bin" ] && [ -f "$b/partitions.bin" ] && [ -f "$b/firmware.bin" ] && [ -f "$boot_app0" ] || { echo "build output is missing a part" >&2; exit 1; }

mkdir -p "$out"
cp "$b/bootloader.bin" "$b/partitions.bin" "$b/firmware.bin" "$out/"
cp "$boot_app0" "$out/boot_app0.bin"
version="$(sed -n 's/^#define FW_VERSION "\(.*\)"/\1/p' "$root/esp32-kiosk/src/version.h")"
# Offsets of the ESP32 layout with partitions min_spiffs.csv: bootloader 0x1000, table 0x8000, otadata helper 0xe000, app0 0x10000.
cat > "$out/manifest.json" <<JSON
{
  "name": "Nirmala kiosk",
  "version": "$version",
  "new_install_prompt_erase": true,
  "builds": [
    {
      "chipFamily": "ESP32",
      "parts": [
        { "path": "bootloader.bin", "offset": 4096 },
        { "path": "partitions.bin", "offset": 32768 },
        { "path": "boot_app0.bin", "offset": 57344 },
        { "path": "firmware.bin", "offset": 65536 }
      ]
    }
  ]
}
JSON
( cd "$out" && sha256sum bootloader.bin partitions.bin boot_app0.bin firmware.bin > SHA256SUMS )
echo "Published v$version to $out"; ls -l "$out"
