// Flashes an Arduino Pro Mini (ATmega328P) through its serial bootloader, from the browser (Web Serial).
// The bootloader speaks a subset of STK500v1: the stock Pro Mini one (ATmegaBOOT, 8 or 16 MHz) and Optiboot both work.
// No page code here, so it also runs under `node --test` (test/avr-flash.test.mjs).

export const PAGE_SIZE = 128;                      // ATmega328P flash page, bytes
export const MAX_SIZE = 30720;                     // 32 KB minus the 2 KB of the stock bootloader
export const BAUDS = [57600, 38400, 115200];       // stock Pro Mini bootloader first, then other common builds
export const LINK_BAUD = 57600;                    // RELAY_LINK_BAUD in shared/relay_proto/relay_proto.h

const STK = { OK: 0x10, INSYNC: 0x14, EOP: 0x20, SYNC: 0x30, ENTER: 0x50, LEAVE: 0x51, ADDRESS: 0x55, PROG: 0x64, READ: 0x74, SIGNATURE: 0x75 };
const FLASH = 0x46;                                // memory type 'F'

export class FlashError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hex = (n, width = 2) => n.toString(16).padStart(width, '0');

// Intel HEX text -> flash image starting at address 0, padded with 0xFF to whole pages.
export function parseHex(text, maxSize = MAX_SIZE) {
  const image = new Uint8Array(maxSize).fill(0xff);
  let base = 0, end = 0, closed = false;
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trim();
    if (!line || closed) continue;
    const bad = (why) => new FlashError(`Bad firmware file, line ${i + 1}: ${why}.`);
    if (!/^:(?:[0-9a-f]{2}){5,}$/i.test(line)) throw bad('not a HEX record');
    const b = line.slice(1).match(/../g).map((h) => parseInt(h, 16));
    const [count, hi, lo, type] = b;
    if (b.length !== count + 5) throw bad('wrong length');
    if (b.reduce((sum, v) => sum + v, 0) & 0xff) throw bad('checksum mismatch');
    const data = b.slice(4, 4 + count);
    if (type === 0) {
      const at = base + (hi << 8 | lo);
      if (at + count > maxSize) throw bad('the firmware does not fit this board');
      image.set(data, at);
      end = Math.max(end, at + count);
    } else if (type === 1) closed = true;
    else if (type === 2) base = (data[0] << 8 | data[1]) * 16;
    else if (type === 4) base = (data[0] << 8 | data[1]) * 65536;
    else if (type !== 3 && type !== 5) throw bad(`unknown record type ${type}`);
  }
  if (!closed || !end) throw new FlashError('Bad firmware file: it is empty or cut off.');
  return image.slice(0, Math.ceil(end / PAGE_SIZE) * PAGE_SIZE);
}

// CRC-16/CCITT-FALSE and framing of the relay protocol (docs/relay-protocol.md).
export function crc16(text) {
  let c = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    c ^= byte << 8;
    for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff;
  }
  return c;
}
export const frame = (json) => `${json}*${hex(crc16(json), 4).toUpperCase()}\n`;
export function parseFrame(line) {                 // the message in "{...}*CRC", or null for log text and damaged lines
  const match = /^(\{.*\})\*([0-9A-F]{4})$/.exec(line);
  if (!match || crc16(match[1]) !== parseInt(match[2], 16)) return null;
  try { return JSON.parse(match[1]); } catch { return null; }
}

// One open serial port: received bytes are buffered and read with a time limit.
export class Link {
  static async open(port, baudRate) {
    await port.open({ baudRate, bufferSize: 4096 });
    const link = new Link();
    link.port = port;
    link.rx = [];
    link.closing = false;
    link.pump = link.receive();
    return link;
  }

  async receive() {
    while (!this.closing && this.port.readable) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) return;
          this.rx.push(...value);
          this.wake?.();
        }
      } catch {
        // Framing and overrun errors are normal while probing baud rates: they end this stream, the port offers a new one.
        await sleep(10);
      } finally {
        this.reader.releaseLock();
      }
    }
  }

  async waitForData(until) {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, Math.max(0, until - performance.now()));
      this.wake = () => { clearTimeout(timer); resolve(); };
    });
    this.wake = null;
  }

  async read(count, ms) {                          // exactly `count` bytes, or null after `ms`
    const until = performance.now() + ms;
    while (this.rx.length < count) {
      if (performance.now() >= until) return null;
      await this.waitForData(until);
    }
    return Uint8Array.from(this.rx.splice(0, count));
  }

  async readLine(ms) {                             // one text line without its newline, or null after `ms`
    const until = performance.now() + ms;
    for (;;) {
      const at = this.rx.indexOf(10);
      if (at >= 0) return String.fromCharCode(...this.rx.splice(0, at + 1)).trim();
      if (performance.now() >= until) return null;
      await this.waitForData(until);
    }
  }

  flush() { this.rx.length = 0; }

  async write(bytes) {
    const writer = this.port.writable.getWriter();
    try { await writer.write(Uint8Array.from(bytes)); } finally { writer.releaseLock(); }
  }

  // The adapter's DTR line reaches RESET through a capacitor: switching it on restarts the board into the bootloader.
  async reset() {
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
    await sleep(250);
    await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
    await sleep(50);
  }

  async close() {
    this.closing = true;
    try { await this.reader?.cancel(); } catch { /* already released */ }
    await this.pump;
    await this.port.close();
  }
}

async function command(link, bytes, answerLength = 0, ms = 1000) {
  await link.write(bytes);
  const answer = await link.read(answerLength + 2, ms);
  if (!answer) throw new FlashError('The bootloader stopped answering. Check the cable and flash again.');
  if (answer[0] !== STK.INSYNC || answer[answerLength + 1] !== STK.OK) throw new FlashError('Lost sync with the bootloader. Flash again.');
  return answer.subarray(1, answerLength + 1);
}

async function inSync(link) {
  link.flush();
  await link.write([STK.SYNC, STK.EOP]);
  const answer = await link.read(2, 200);
  return answer?.[0] === STK.INSYNC && answer[1] === STK.OK;
}

async function connect(port, { bauds, rounds, log }) {
  for (let round = 1; round <= rounds; round++) {
    for (const baud of bauds) {
      const link = await Link.open(port, baud);
      let found = false;
      try {
        await link.reset();
        for (let i = 0; i < 8 && !found; i++) found = await inSync(link);
        if (found) {
          await sleep(50);                         // let answers to the earlier tries arrive, then check again
          found = await inSync(link);
        }
      } finally {
        if (!found) await link.close();
      }
      if (found) return { link, baud };
    }
    if (round === 1 && rounds > 1) log('No answer yet. If your adapter has no DTR wire, press the reset button on the Pro Mini now.');
  }
  // A stock Pro Mini that was reset by the watchdog stays stuck in its bootloader until the power is removed.
  throw new FlashError('No bootloader answered. Check that TXO and RXI are crossed, GND is connected and the kiosk wire is off RXI. Then unplug the adapter for a few seconds and try again.');
}

const address = (byteAddress) => [STK.ADDRESS, (byteAddress >> 1) & 0xff, (byteAddress >> 9) & 0xff, STK.EOP];   // in words

// Writes `image` (from parseHex), reads it all back, then restarts the board.
export async function flashAvr(port, image, { log = () => {}, progress = () => {}, bauds = BAUDS, rounds = 3 } = {}) {
  const { link, baud } = await connect(port, { bauds, rounds, log });
  try {
    log(`Bootloader found at ${baud} baud.`);
    const sig = await command(link, [STK.SIGNATURE, STK.EOP], 3);
    const id = [...sig].map((v) => hex(v)).join(' ');
    if (sig[0] !== 0x1e || sig[1] !== 0x95 || (sig[2] !== 0x0f && sig[2] !== 0x14)) {
      throw new FlashError(`This chip is not an ATmega328P (signature ${id}). Nothing was written.`);
    }
    log(`ATmega328P (signature ${id}). Writing ${image.length} bytes.`);
    await command(link, [STK.ENTER, STK.EOP]);

    const pages = [];
    for (let at = 0; at < image.length; at += PAGE_SIZE) pages.push([at, image.subarray(at, at + PAGE_SIZE)]);
    for (const [at, page] of pages) {
      await command(link, address(at));
      await command(link, [STK.PROG, page.length >> 8, page.length & 0xff, FLASH, ...page, STK.EOP], 0, 3000);
      progress('write', at + page.length, image.length);
    }
    log('Reading it back.');
    for (const [at, page] of pages) {
      await command(link, address(at));
      const back = await command(link, [STK.READ, page.length >> 8, page.length & 0xff, FLASH, STK.EOP], page.length, 3000);
      if (back.some((v, i) => v !== page[i])) throw new FlashError(`Verification failed at address 0x${hex(at, 4)}. Flash again.`);
      progress('verify', at + page.length, image.length);
    }
    await command(link, [STK.LEAVE, STK.EOP]);
    await link.reset();                            // start the new firmware
    return { baud, signature: id, bytes: image.length };
  } finally {
    await link.close();
  }
}

// Asks the freshly flashed relay driver who it is ("hello" of the relay protocol; no relay is switched).
// Resolves with its answer {fw, relays, rst, ...}, or null if it stays silent.
export async function checkController(port, { baud = LINK_BAUD, bootWait = 2500, tries = 4 } = {}) {
  const link = await Link.open(port, baud);
  try {
    await link.reset();
    await sleep(bootWait);                         // the bootloader waits a second or two before it starts the firmware
    for (let id = 1; id <= tries; id++) {
      link.flush();
      await link.write(new TextEncoder().encode(frame(JSON.stringify({ v: 1, id, t: 'cmd', op: 'hello' }))));
      const until = performance.now() + 700;
      let line;
      while ((line = await link.readLine(until - performance.now())) !== null) {
        const message = parseFrame(line);
        if (message?.t === 'ack' && message.id === id) return message;
      }
    }
    return null;
  } finally {
    await link.close();
  }
}

// Asks the flashed driver who it is, and finds out whether the build matched the board: with the build for the other
// crystal the driver still runs, but its serial port is twice (or half) as fast.
// Resolves with {answer, mhz: the board's frequency}, or {answer: null, mhz: null} if it stays silent at both speeds.
export async function checkClock(port, mhz, options = {}) {
  let answer = await checkController(port, options);
  if (answer) return { answer, mhz };
  const other = mhz === 8 ? 16 : 8;
  answer = await checkController(port, { ...options, baud: (LINK_BAUD * other) / mhz });
  return { answer, mhz: answer ? other : null };
}
