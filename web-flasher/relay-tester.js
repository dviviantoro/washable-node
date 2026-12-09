// Switches the relay driver's relays from the browser (Web Serial), with the kiosk's protocol (docs/relay-protocol.md).
// The driver stays in charge: a relay closed here opens by itself after `ttl` seconds, and all open within 3 s once this
// page stops talking. No page code here, so it also runs under `node --test` (test/relay-tester.test.mjs).
import { Link, FlashError, LINK_BAUD, frame, parseFrame } from './avr-flash.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class RelayTester {
  // onChange: mask / answering / refused changed.  onLost: the adapter went away.
  constructor({ onChange = () => {}, onLost = () => {}, bootWait = 2500, tries = 4, beatMs = 1000, lostMs = 3000, ttl = 60 } = {}) {
    Object.assign(this, { onChange, onLost, bootWait, tries, beatMs, lostMs, ttl });
    this.link = null;
  }

  get connected() { return this.link !== null; }

  // Restarts the board (all relays open), then asks who it is. Resolves with its answer {fw, relays, ...}.
  async connect(port) {
    const link = await Link.open(port, LINK_BAUD);
    let hello = null;
    try {
      await link.reset();
      await sleep(this.bootWait);                  // the bootloader waits a second or two before it starts the firmware
      for (let id = 1; id <= this.tries && !hello; id++) {
        link.flush();
        await link.write(this.encode({ id, t: 'cmd', op: 'hello' }));
        const until = performance.now() + 700;
        let line;
        while (!hello && (line = await link.readLine(until - performance.now())) !== null) {
          const message = parseFrame(line);
          if (message?.t === 'ack' && message.id === id) hello = message;
        }
      }
      if (!hello) throw new FlashError('The relay driver does not answer. Check that TXO and RXI are crossed, GND is connected, the kiosk wire is off RXI and the board was flashed for its own frequency.');
    } catch (error) {
      await link.close();
      throw error;
    }
    Object.assign(this, { link, port, id: this.tries, seq: 0, mask: hello.mask ?? 0, answering: true, refused: null, heard: performance.now(), queue: Promise.resolve() });
    this.timer = setInterval(() => this.beat(), this.beatMs);
    this.reading = this.read(link);
    return hello;
  }

  // relay: 1..4
  set(relay, on) {
    this.refused = null;
    return this.send({ id: ++this.id, t: 'cmd', op: 'relay', ...(on ? { on: [relay], ttl: this.ttl } : { off: [relay] }) });
  }

  allOff() {
    this.refused = null;
    return this.send({ id: ++this.id, t: 'cmd', op: 'alloff' });
  }

  async disconnect() {
    if (!this.link) return;
    clearInterval(this.timer);
    await this.allOff();
    await sleep(50);                               // let it leave the adapter before the port closes
    const link = this.link;
    if (!link) return;                             // the adapter went away meanwhile
    this.link = null;
    await this.reading;
    await link.close();
  }

  encode(message) {
    return new TextEncoder().encode(frame(JSON.stringify({ v: 1, ...message })));
  }

  send(message) {                                  // one write at a time: the port has a single writer
    const link = this.link;
    if (link) this.queue = this.queue.then(() => link.write(this.encode(message))).catch(() => this.lost(link));
    return this.queue;
  }

  beat() {                                         // without a heartbeat the driver opens all relays after 3 s
    this.send({ t: 'hb', seq: ++this.seq });
    if (this.answering && performance.now() - this.heard > this.lostMs) {
      this.answering = false;
      this.onChange();
    }
  }

  async read(link) {
    while (this.link === link) {
      const line = await link.readLine(250);
      if (this.link !== link) return;
      if (line === null) {
        if (!this.port.readable) this.lost(link);
        continue;
      }
      const message = parseFrame(line);
      if (!message) continue;
      this.heard = performance.now();
      this.answering = true;
      if (message.mask !== undefined) this.mask = message.mask;
      if (message.t === 'nack') this.refused = message.err;
      this.onChange();
    }
  }

  lost(link) {
    if (this.link !== link) return;
    clearInterval(this.timer);
    this.link = null;
    link.close().catch(() => {});
    this.onLost();
  }
}
