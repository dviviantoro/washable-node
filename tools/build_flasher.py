#!/usr/bin/env python3
"""Build the web flasher: the page in web-flasher/ plus the firmware it writes, in one static folder.

    python3 tools/build_flasher.py              # builds the firmware with PlatformIO and fills _site/
    python3 -m http.server -d _site 8000        # try it: http://localhost:8000 in Chrome or Edge

.github/workflows/web-flasher.yml runs the same command and publishes the folder to GitHub Pages.
The installer script and the fonts come from registry.npmjs.org and are checked against the checksums below.
"""
import argparse
import base64
import datetime
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE_FILES = ["index.html", "flasher.css", "app.js", "avr-flash.js", "relay-tester.js"]
KIOSK_ENV = "esp32-3248s035"
DRIVER_BUILDS = {"8mhz": "promini_8mhz", "16mhz": "promini_16mhz"}    # by crystal; the page picks the file

# (npm package, its checksum as package-lock.json writes it, {path in the package: path in the site})
PACKAGES = [
    ("esp-web-tools/-/esp-web-tools-10.5.2.tgz",
     "sha512-i5qsHv1bnrb/9gmKEN7qIaDTMOMy6OctrgFVXStrU2s79erY2Z7IKydveNk0eDhQTarfwyR4eXspOUIF6kYawg==",
     {"dist/web/": "vendor/esp-web-tools/", "LICENSE": "vendor/esp-web-tools/LICENSE"}),
    ("@fontsource-variable/fredoka/-/fredoka-5.3.1.tgz",
     "sha512-3LRAz0YVjTw/B4oa9T3J0uN/cuEbrGYXEeWHRvAkqLuhYwgAnLRJA7aeTBC0K2VezY+wXSfYRbhgVLVvJtbr9w==",
     {"files/fredoka-latin-wght-normal.woff2": "vendor/fonts/fredoka.woff2", "LICENSE": "vendor/fonts/fredoka-LICENSE"}),
    ("@fontsource-variable/nunito/-/nunito-5.3.1.tgz",
     "sha512-u19JtI1Qw2Hn0875WF1a3ggiLj+hy5pgS+/JDuYOh/YpzK9cOa4M+DyIWXveA23BMaPKXzacelgz7RSswOXjPQ==",
     {"files/nunito-latin-wght-normal.woff2": "vendor/fonts/nunito.woff2", "LICENSE": "vendor/fonts/nunito-LICENSE"}),
]


def output(*command):
    return subprocess.run(command, cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()


def find_pio():
    pio = shutil.which("pio") or Path.home() / ".platformio/penv/bin/pio"
    if not Path(pio).exists():
        sys.exit("PlatformIO not found: install it, or put `pio` on PATH.")
    return str(pio)


def firmware_version(source):
    match = re.search(r'#define\s+FW_VERSION\s+"([^"]+)"', (ROOT / source).read_text(encoding="utf-8"))
    if not match:
        sys.exit(f"No FW_VERSION in {source}")
    return match.group(1)


def commit():
    try:
        name = output("git", "rev-parse", "--short", "HEAD")
        return name + ("+local" if output("git", "status", "--porcelain") else "")
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def add_kiosk(site, pio, version):
    extra = json.loads(output(pio, "project", "metadata", "-d", "esp32-kiosk", "-e", KIOSK_ENV, "--json-output"))[KIOSK_ENV]["extra"]
    images = [(int(image["offset"], 16), Path(image["path"])) for image in extra["flash_images"]]    # bootloader, partitions, boot_app0
    images.append((int(extra["application_offset"], 16), ROOT / "esp32-kiosk/.pio/build" / KIOSK_ENV / "firmware.bin"))
    folder = site / "esp32"
    folder.mkdir()
    for _, source in images:
        shutil.copy(source, folder / source.name)
    manifest = {
        "name": "Nirmala kiosk",
        "version": version,
        "new_install_prompt_erase": True,     # without this the installer erases the chip: Wi-Fi, PIN and settings
        "new_install_improv_wait_time": 0,    # the kiosk has no Improv support, so do not wait for it
        "builds": [{"chipFamily": "ESP32", "parts": [{"path": source.name, "offset": offset} for offset, source in images]}],
    }
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def add_driver(site):
    folder = site / "promini"
    folder.mkdir()
    for clock, env in DRIVER_BUILDS.items():
        shutil.copy(ROOT / "promini-relay/.pio/build" / env / "firmware.hex", folder / f"relay-{clock}.hex")


def add_vendor(site):
    for package, integrity, wanted in PACKAGES:
        url = f"https://registry.npmjs.org/{package}"
        with urllib.request.urlopen(url, timeout=60) as response:
            data = response.read()
        if "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode() != integrity:
            sys.exit(f"Checksum mismatch, not using {url}")
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
            for source, target in wanted.items():
                if source.endswith("/"):
                    folder = f"package/{source}"
                    files = [(m.name, target + m.name[len(folder):]) for m in tar.getmembers()
                             if m.isfile() and m.name.startswith(folder) and "/" not in m.name[len(folder):]]
                else:
                    files = [(f"package/{source}", target)]
                if not files:
                    sys.exit(f"Nothing at {source} in {url}")
                for name, destination in files:
                    path = site / destination
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(tar.extractfile(name).read())


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=ROOT / "_site", help="folder to fill (default: _site/)")
    site = parser.parse_args().out.resolve()
    if site.exists() and any(site.iterdir()) and not (site / "build.json").exists():
        sys.exit(f"{site} is not empty and was not made by this script. Choose another --out.")

    info = {
        "kiosk": firmware_version("esp32-kiosk/src/version.h"),
        "relay": firmware_version("promini-relay/src/main.cpp"),
        "commit": commit(),
        "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "repo": os.environ.get("GITHUB_REPOSITORY", ""),
    }
    pio = find_pio()
    subprocess.run([pio, "run", "-d", "esp32-kiosk", "-e", KIOSK_ENV], cwd=ROOT, check=True)
    envs = [argument for env in DRIVER_BUILDS.values() for argument in ("-e", env)]
    subprocess.run([pio, "run", "-d", "promini-relay", *envs], cwd=ROOT, check=True)

    shutil.rmtree(site, ignore_errors=True)
    site.mkdir(parents=True)
    (site / "build.json").write_text(json.dumps(info) + "\n", encoding="utf-8")    # first: a half-built folder can be rebuilt over
    for name in PAGE_FILES:
        shutil.copy(ROOT / "web-flasher" / name, site / name)
    add_kiosk(site, pio, info["kiosk"])
    add_driver(site)
    add_vendor(site)
    print(f"\nFlasher ready in {site}  (kiosk {info['kiosk']}, relay driver {info['relay']})")
    print(f"Try it: python3 -m http.server -d '{site}' 8000   then open http://localhost:8000 in Chrome or Edge")


if __name__ == "__main__":
    main()
