// node --test web-flasher/test/avr-flash.test.mjs        (no dependencies, no hardware)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHex, crc16, frame, flashAvr, checkController, FlashError, PAGE_SIZE } from '../avr-flash.js';

// A stand-in Pro Mini: bootloader for a short time after a DTR reset, then the relay driver firmware.
class FakeBoard {
  constructor(options = {}) {
    Object.assign(this, { bootBaud: 57600, signature: [0x1e, 0x95, 0x0f], corruptAt: -1, bootloader: true, answersHello: true }, options);
    this.flash = new Uint8Array(32768).fill(0xff);
    this.pageWrites = 0;
    this.resets = 0;
    this.bootUntil = 0;
  }

  reset() {
    this.resets++;
    this.bootUntil = performance.now() + 600;
    this.pending = [];
    this.line = '';
    this.address = 0;
  }

  receive(bytes, baud, port) {
    if (this.bootloader && performance.now() < this.bootUntil) {
      if (baud !== this.bootBaud) port.framingError();
      else this.stk500(bytes, port);
    } else this.firmware(bytes, baud, port);
  }

  stk500(bytes, port) {
    this.pending.push(...bytes);
    for (;;) {
      const [op, a, b] = this.pending;
      let size = 2;
      if (op === 0x55) size = 4;
      if (op === 0x74) size = 5;
      if (op === 0x64) size = this.pending.length < 3 ? Infinity : 5 + (a << 8 | b);
      if (this.pending.length < size) return;
      const command = this.pending.splice(0, size);
      if (command.at(-1) !== 0x20) continue;
      let data = [];
      if (op === 0x75) data = this.signature;
      if (op === 0x55) this.address = (a | b << 8) * 2;
      if (op === 0x64) { this.flash.set(command.slice(4, -1), this.address); this.pageWrites++; }
      if (op === 0x74) {
        data = [...this.flash.slice(this.address, this.address + (a << 8 | b))];
        const bad = this.corruptAt - this.address;
        if (bad >= 0 && bad < data.length) data[bad] ^= 1;
      }
      this.bootUntil = performance.now() + 600;
      port.deliver(Uint8Array.from([0x14, ...data, 0x10]));
    }
  }

  firmware(bytes, baud, port) {
    if (!this.answersHello || baud !== 57600) return;
    this.line += new TextDecoder().decode(bytes);
    const lines = this.line.split('\n');
    this.line = lines.pop();
    for (const line of lines) {
      const [json, crc] = line.split('*');
      if (crc16(json) !== parseInt(crc, 16)) continue;
      const { id } = JSON.parse(json);
      const ack = JSON.stringify({ v: 1, t: 'ack', id, ok: 1, mask: 0, up: 2, fw: '0.2.0', relays: 8, rst: 'pin' });
      port.deliver(new TextEncoder().encode(`some log text\n${frame(ack)}`));
    }
  }
}

// The parts of a Web Serial SerialPort the uploader uses.
class FakePort {
  constructor(board) { this.board = board; this.dtr = false; this.opened = []; this.readable = null; }
  newStream() { this.readable = new ReadableStream({ start: (controller) => { this.source = controller; } }); }
  async open({ baudRate }) {
    assert.equal(this.readable, null, 'port opened while already open');
    this.opened.push(baudRate);
    this.newStream();
    this.writable = new WritableStream({ write: (chunk) => this.board.receive(chunk, baudRate, this) });
  }
  deliver(bytes) {
    const source = this.source;
    setTimeout(() => { try { source.enqueue(bytes); } catch { /* closed meanwhile */ } }, 1);
  }
  framingError() {                                  // like Web Serial: this stream fails, a fresh one takes its place
    const old = this.source;
    this.newStream();
    old.error(new Error('framing error'));
  }
  async close() {
    assert.ok(!this.readable.locked && !this.writable.locked, 'port closed while a stream is still locked');
    this.readable = this.writable = null;
  }
  async setSignals({ dataTerminalReady }) {
    if (dataTerminalReady && !this.dtr) this.board.reset();
    this.dtr = dataTerminalReady;
  }
}

const record = (address, type, data) => {
  const bytes = [data.length, address >> 8, address & 0xff, type, ...data];
  bytes.push((256 - (bytes.reduce((a, b) => a + b, 0) & 0xff)) & 0xff);
  return `:${bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
};
const toHex = (data) => {
  const lines = [];
  for (let at = 0; at < data.length; at += 16) lines.push(record(at, 0, [...data.slice(at, at + 16)]));
  return [...lines, record(0, 1, []), ''].join('\r\n');
};
const firmware = Uint8Array.from({ length: 1000 }, (_, i) => (i * 37 + 11) & 0xff);

test('reads a HEX file and pads it to whole pages', () => {
  const image = parseHex(toHex(firmware));
  assert.equal(image.length, Math.ceil(firmware.length / PAGE_SIZE) * PAGE_SIZE);
  assert.deepEqual(image.slice(0, firmware.length), firmware);
  assert.ok(image.slice(firmware.length).every((b) => b === 0xff));
});

test('refuses damaged, cut off or oversized HEX files', () => {
  const good = toHex(firmware);
  assert.throws(() => parseHex(good.replace(/^:10000000../, ':1000000000')), FlashError);   // changed byte, old checksum
  assert.throws(() => parseHex(good.split('\r\n').slice(0, 5).join('\n')), /cut off/);
  assert.throws(() => parseHex(`${record(30720, 0, [1, 2])}\n${record(0, 1, [])}`), /does not fit/);
  assert.throws(() => parseHex('<!doctype html>'), FlashError);
});

test('frames match the relay protocol document', () => {
  assert.ok(frame('{"v":1,"t":"hb","seq":42}').endsWith('*9ADA\n'));
  assert.ok(frame('{"v":1,"id":1,"t":"cmd","op":"hello","fw":"1.1.0","machine":"03"}').endsWith('*F787\n'));
});

test('writes, verifies and restarts a board with the stock bootloader', async () => {
  const board = new FakeBoard();
  const port = new FakePort(board);
  const seen = { write: 0, verify: 0 };
  const image = parseHex(toHex(firmware));
  const result = await flashAvr(port, image, { progress: (phase, at, total) => { seen[phase] = at / total; } });
  assert.equal(result.baud, 57600);
  assert.deepEqual(board.flash.slice(0, image.length), image);
  assert.deepEqual(seen, { write: 1, verify: 1 });
  assert.equal(board.resets, 2);                    // into the bootloader, then into the new firmware
  assert.equal(port.readable, null);                // left closed
});

test('finds a bootloader at another speed despite framing errors', async () => {
  const board = new FakeBoard({ bootBaud: 115200 });
  const port = new FakePort(board);
  const result = await flashAvr(port, parseHex(toHex(firmware)));
  assert.equal(result.baud, 115200);
  assert.deepEqual(port.opened, [57600, 38400, 115200]);
});

test('refuses another chip and writes nothing', async () => {
  const board = new FakeBoard({ signature: [0x1e, 0x94, 0x06] });     // ATmega168
  await assert.rejects(flashAvr(new FakePort(board), parseHex(toHex(firmware))), /not an ATmega328P/);
  assert.equal(board.pageWrites, 0);
});

test('reports a mismatch when reading back', async () => {
  const board = new FakeBoard({ corruptAt: 300 });
  const port = new FakePort(board);
  await assert.rejects(flashAvr(port, parseHex(toHex(firmware))), /Verification failed at address 0x0100/);
  assert.equal(port.readable, null);
});

test('gives up with advice when no bootloader answers', async () => {
  const messages = [];
  const port = new FakePort(new FakeBoard({ bootloader: false, answersHello: false }));
  await assert.rejects(flashAvr(port, parseHex(toHex(firmware)), { bauds: [57600], rounds: 2, log: (m) => messages.push(m) }), /No bootloader answered/);
  assert.match(messages[0], /press the reset button/);
});

test('asks the flashed driver who it is', async () => {
  const answer = await checkController(new FakePort(new FakeBoard()), { bootWait: 700 });
  assert.equal(answer.fw, '0.2.0');
  assert.equal(answer.relays, 8);
});

test('reports a silent driver', async () => {
  const port = new FakePort(new FakeBoard({ answersHello: false }));
  assert.equal(await checkController(port, { bootWait: 700, tries: 2 }), null);
});
