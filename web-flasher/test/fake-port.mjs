// The parts of a Web Serial SerialPort that the page code uses, wired to a stand-in board:
// board.receive(bytes, baudRate, port) gets what is written, board.reset() follows a DTR pulse.
import assert from 'node:assert/strict';

export class FakePort {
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
    if (this.unplugged) return;
    assert.ok(!this.readable.locked && !this.writable.locked, 'port closed while a stream is still locked');
    this.readable = this.writable = null;
  }
  unplug() {                                        // like Web Serial after the adapter is pulled out
    const old = this.source;
    this.readable = this.writable = null;
    this.unplugged = true;
    old.error(new Error('device lost'));
  }
  async setSignals({ dataTerminalReady }) {
    if (dataTerminalReady && !this.dtr) this.board.reset();
    this.dtr = dataTerminalReady;
  }
}
