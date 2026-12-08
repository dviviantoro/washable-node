// Page logic: build info, and the relay driver card (flash and relay test). The kiosk card is ESP Web Tools' own button.
import { parseHex, flashAvr, checkController, FlashError } from './avr-flash.js';
import { RelayTester } from './relay-tester.js';

const $ = (selector) => document.querySelector(selector);
const button = $('#flash-driver');
const connectButton = $('#test-connect');
const offButton = $('#test-off');
const relayButtons = [...document.querySelectorAll('[data-relay]')];
const supported = 'serial' in navigator;
let build = {};
let busy = false;                                  // flashing
let connecting = false;                            // the tester is connecting or disconnecting
let driverFw = '';

function show(state, text, fraction) {
  $('#progress').dataset.state = state;
  $('#status').textContent = text;
  if (fraction === undefined) return;
  const percent = Math.round(fraction * 100);
  $('#water').style.transform = `translateY(${112 - fraction * 108}px)`;
  $('#percent').textContent = { idle: '', done: '✓', warn: '!', error: '✕' }[state] ?? `${percent}%`;
  $('.porthole').setAttribute('aria-valuenow', percent);
}

function log(line) {
  const box = $('#log');
  box.textContent += `${line}\n`;
  box.scrollTop = box.scrollHeight;
}

const portProblem = (error) => (error instanceof FlashError ? error.message : `Could not use the port. Close other programs that use it and try again. (${error.message})`);

// Flashing and testing share the adapter, so only one of them can run.
function enable() {
  const testing = connecting || tester.connected;
  button.disabled = busy || !supported || testing;
  $('#flash-blocked').hidden = !testing;
  connectButton.disabled = busy || connecting || !supported;
  connectButton.textContent = tester.connected ? 'Disconnect tester' : 'Connect tester';
}

async function flash() {
  if (busy) return;
  let port;
  try { port = await navigator.serial.requestPort(); } catch { return; }      // the port dialog was closed

  busy = true;
  enable();
  $('#log').textContent = '';
  let done = 0;
  try {
    show('busy', 'Connecting to the bootloader…', 0);
    const response = await fetch('promini/relay.hex', { cache: 'no-store' });
    if (!response.ok) throw new FlashError(`Could not load the firmware file (HTTP ${response.status}).`);
    const image = parseHex(await response.text());
    log(`Relay driver ${build.relay ?? ''}.`);
    await flashAvr(port, image, {
      log: (message) => { log(message); show('busy', message); },
      progress: (phase, at, total) => {
        done = (phase === 'write' ? 0 : 0.5) + (0.5 * at) / total;
        show('busy', phase === 'write' ? 'Writing…' : 'Verifying…', done);
      },
    });
    show('busy', 'Written and verified. Waiting for the driver to start…', 1);
    const answer = await checkController(port);
    if (answer) show('done', `Done. The driver answers: firmware ${answer.fw}, ${answer.relays} relays.`, 1);
    else show('warn', 'Written and verified, but the driver does not answer. Is this a 3.3 V / 8 MHz Pro Mini?', 1);
  } catch (error) {
    show('error', portProblem(error), done);
  } finally {
    log($('#status').textContent);
    busy = false;
    enable();
  }
}

// ---- relay test ----------------------------------------------------------------------------------------------------
const tester = new RelayTester({
  onChange: paintTester,
  onLost: () => {
    say('The adapter went away. The driver opens all relays by itself within 3 seconds.', 'error');
    paintTester();
    enable();
  },
});

function say(text, state = '') {
  const status = $('#test-status');
  if (status.textContent !== text) status.textContent = text;   // a screen reader reads changes only
  status.dataset.state = state;
}

function paintTester() {
  const live = tester.connected && tester.answering;
  for (const relay of relayButtons) {
    const on = live && Boolean(tester.mask & (1 << (relay.dataset.relay - 1)));
    relay.disabled = !live;
    relay.setAttribute('aria-pressed', on);
    relay.querySelector('em').textContent = live ? (on ? 'ON' : 'off') : '–';
  }
  offButton.disabled = !live;
  if (!tester.connected || connecting) return;
  if (!tester.answering) say('The driver stopped answering. Check the wiring.', 'error');
  else if (tester.refused) say(`The driver refused: ${tester.refused}.`, 'error');
  else say(`Connected, firmware ${driverFw}. Press a relay to switch it; it opens by itself after ${tester.ttl} s.`, 'done');
}

async function toggleTester() {
  if (busy || connecting) return;
  let port;
  if (!tester.connected) {
    try { port = await navigator.serial.requestPort(); } catch { return; }    // the port dialog was closed
  }
  connecting = true;
  enable();
  try {
    if (tester.connected) {
      await tester.disconnect();
      say('Disconnected. All relays are open.');
    } else {
      say('Connecting… the board restarts, this takes a few seconds.');
      const hello = await tester.connect(port);
      driverFw = hello.fw;
      if (hello.relays !== relayButtons.length) {
        await tester.disconnect();
        throw new FlashError(`This driver runs firmware ${hello.fw} with ${hello.relays} relays. Flash it first.`);
      }
    }
  } catch (error) {
    say(portProblem(error), 'error');
  } finally {
    connecting = false;
    enable();
    paintTester();
  }
}

connectButton.addEventListener('click', toggleTester);
offButton.addEventListener('click', () => tester.allOff());
relayButtons.forEach((relay) => relay.addEventListener('click', () => {
  tester.set(Number(relay.dataset.relay), relay.getAttribute('aria-pressed') !== 'true');
}));

button.addEventListener('click', flash);
window.addEventListener('beforeunload', (event) => { if (busy) event.preventDefault(); });

if (!supported) {
  $('#unsupported').hidden = false;
  show('idle', 'This browser cannot flash. Use Chrome or Edge on a computer.');
  say('This browser cannot reach the adapter.');
}
enable();

fetch('build.json', { cache: 'no-store' })
  .then((response) => response.json())
  .then((info) => {
    build = info;
    document.querySelectorAll('[data-version]').forEach((el) => { el.textContent = `firmware ${info[el.dataset.version]}`; });
    const date = new Date(info.built).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    $('#build').textContent = `build ${info.commit} · ${date}`;
    $('#build').hidden = false;
    if (info.repo) {
      $('#repo').href = `https://github.com/${info.repo}`;
      $('#repo').hidden = false;
    }
  })
  .catch(() => {});

// A blocked or missing installer script would leave a button that does nothing: say so instead.
setTimeout(() => {
  if (!customElements.get('esp-web-install-button')) $('#kiosk-hint').textContent = 'The installer did not load. Reload the page.';
}, 8000);
