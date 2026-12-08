// node --test web-flasher/test/relay-tester.test.mjs     (needs a C++ compiler, no hardware)
// The browser's relay tester against the real controller logic (promini-relay/src/ctrl_core.h), built for this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RelayTester } from '../relay-tester.js';
import { FlashError } from '../avr-flash.js';
import { FakePort } from './fake-port.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'relay-tester-'));
const binary = join(dir, 'controller');
execFileSync('c++', ['-std=c++11', '-I', join(root, 'shared/relay_proto'), join(root, 'promini-relay/test/host_main.cpp'), '-o', binary]);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(condition, ms = 2000) {
  const end = performance.now() + ms;
  while (!condition() && performance.now() < end) await sleep(10);
  return condition();
}

// A Pro Mini made of that program: relays[1..4] are what it drives; a reset restarts it after a short "bootloader" pause.
class Driver {
  constructor() { this.process = null; this.resets = 0; this.relays = new Set(); this.silent = false; this.line = ''; }

  reset() {
    this.stop();
    this.resets++;
    this.relays.clear();
    const started = performance.now();
    this.readyAt = started + 100;
    const child = spawn(binary);
    const now = () => Math.round(performance.now() - started);
    let out = '';
    child.stdout.on('data', (data) => {
      out += data;
      const lines = out.split('\n');
      out = lines.pop();
      for (const line of lines) {
        const [kind, a, b] = line.split(' ');
        if (kind === 'RELAY') this.relays[b === '1' ? 'add' : 'delete'](Number(a));
        if (kind === 'TX' && !this.silent) this.port.deliver(new TextEncoder().encode(`${line.slice(3)}\n`));
      }
    });
    child.stdin.on('error', () => {});
    this.process = child;
    this.say = (text) => child.stdin.write(text);
    this.now = now;
    this.clock = setInterval(() => this.say(`TICK ${now()}\n`), 20);
  }

  receive(bytes, baud, port) {
    this.port = port;
    if (!this.process || baud !== 57600 || performance.now() < this.readyAt) return;
    this.line += new TextDecoder().decode(bytes);
    const lines = this.line.split('\n');
    this.line = lines.pop();
    for (const line of lines) this.say(`T${this.now()} ${line}\n`);
  }

  stop() { clearInterval(this.clock); this.process?.kill(); this.process = null; }
  closed() { return [...this.relays].sort().join(); }
}

async function setUp(options = {}) {
  const driver = new Driver();
  const port = new FakePort(driver);
  const events = { changes: 0, lost: 0 };
  const tester = new RelayTester({ bootWait: 200, onChange: () => events.changes++, onLost: () => events.lost++, ...options });
  const hello = await tester.connect(port);
  return { driver, port, tester, hello, events, end: async () => { await tester.disconnect(); driver.stop(); } };
}

test('connecting restarts the driver and reports it, with every relay open', async () => {
  const { driver, tester, hello, end } = await setUp();
  assert.equal(driver.resets, 1);
  assert.equal(hello.relays, 4);
  assert.equal(tester.connected, true);
  assert.equal(tester.mask, 0);
  assert.equal(driver.closed(), '');
  await end();
});

test('each relay closes and opens on its own, and the reported state follows', async () => {
  const { driver, tester, end } = await setUp();
  for (const relay of [1, 2, 3, 4]) {
    tester.set(relay, true);
    assert.ok(await until(() => tester.mask === 1 << (relay - 1)), `relay ${relay} on, mask ${tester.mask}`);
    assert.equal(driver.closed(), String(relay));
    tester.set(relay, false);
    assert.ok(await until(() => tester.mask === 0), `relay ${relay} off`);
    assert.equal(driver.closed(), '');
  }
  tester.set(1, true);
  tester.set(4, true);                              // two at once, written one after the other
  assert.ok(await until(() => tester.mask === 9));
  tester.allOff();
  assert.ok(await until(() => tester.mask === 0));
  assert.equal(driver.closed(), '');
  await end();
});

test('the heartbeat keeps a relay closed past the 3 s failsafe', async () => {
  const { driver, tester, end } = await setUp();
  tester.set(2, true);
  await sleep(4500);
  assert.equal(driver.closed(), '2');
  assert.equal(tester.answering, true);
  await end();
});

test('a relay opens by itself when its time is up', async () => {
  const { driver, tester, end } = await setUp({ ttl: 1 });
  tester.set(3, true);
  assert.ok(await until(() => tester.mask === 4));
  assert.ok(await until(() => tester.mask === 0, 3000), 'still closed after the ttl');
  assert.equal(driver.closed(), '');
  await end();
});

test('disconnecting opens the relays at once and releases the port', async () => {
  const { driver, port, tester } = await setUp();
  tester.set(1, true);
  assert.ok(await until(() => driver.closed() === '1'));
  await tester.disconnect();
  assert.ok(await until(() => driver.closed() === '', 500));
  assert.equal(tester.connected, false);
  assert.equal(port.readable, null);
  driver.stop();
});

test('if the page just stops talking (tab closed), the driver opens the relays itself', async () => {
  const { driver, tester, end } = await setUp();
  tester.set(4, true);
  assert.ok(await until(() => driver.closed() === '4'));
  clearInterval(tester.timer);                      // no more heartbeats, nothing else said
  assert.ok(await until(() => driver.closed() === '', 4500), 'still closed after 4.5 s of silence');
  await end();
});

test('a driver that stops answering is noticed, and noticed again when it is back', async () => {
  const { driver, tester, end } = await setUp({ beatMs: 100, lostMs: 400 });
  driver.silent = true;
  assert.ok(await until(() => tester.answering === false));
  driver.silent = false;
  assert.ok(await until(() => tester.answering === true));
  await end();
});

test('an adapter that is pulled out is reported', async () => {
  const { driver, port, tester, events } = await setUp({ beatMs: 100 });
  port.unplug();
  assert.ok(await until(() => events.lost === 1), 'onLost not called');
  assert.equal(tester.connected, false);
  driver.stop();
});

test('no driver: a plain message, and the port is released', async () => {
  const port = new FakePort({ reset() {}, receive() {} });
  const tester = new RelayTester({ bootWait: 50, tries: 2 });
  await assert.rejects(tester.connect(port), (error) => error instanceof FlashError && /does not answer/.test(error.message));
  assert.equal(tester.connected, false);
  assert.equal(port.readable, null);
});
