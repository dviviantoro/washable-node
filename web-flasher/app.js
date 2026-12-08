// Page logic: build info, and the relay driver card. (The kiosk card is ESP Web Tools' own button and dialog.)
import { parseHex, flashAvr, checkController, FlashError } from './avr-flash.js';

const $ = (selector) => document.querySelector(selector);
const button = $('#flash-driver');
const radios = [...document.querySelectorAll('input[name=level]')];
const supported = 'serial' in navigator;
let build = {};
let busy = false;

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

function enable() {
  button.disabled = busy || !supported || !radios.some((r) => r.checked);
  radios.forEach((r) => { r.disabled = busy; });
}

async function flash() {
  const level = radios.find((r) => r.checked)?.value;
  if (!level || busy) return;
  let port;
  try { port = await navigator.serial.requestPort(); } catch { return; }      // the port dialog was closed

  busy = true;
  enable();
  $('#log').textContent = '';
  let done = 0;
  try {
    show('busy', 'Connecting to the bootloader…', 0);
    const response = await fetch(`promini/relay-active-${level}.hex`, { cache: 'no-store' });
    if (!response.ok) throw new FlashError(`Could not load the firmware file (HTTP ${response.status}).`);
    const image = parseHex(await response.text());
    log(`Relay driver ${build.relay ?? ''} for an active-${level} relay board.`);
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
    show('error', error instanceof FlashError ? error.message : `Could not use the port. Close other programs that use it and try again. (${error.message})`, done);
  } finally {
    log($('#status').textContent);
    busy = false;
    enable();
  }
}

radios.forEach((r) => r.addEventListener('change', () => {
  enable();
  if (supported) show('idle', 'Ready. Connect the adapter, then press Flash.', 0);
}));
button.addEventListener('click', flash);
window.addEventListener('beforeunload', (event) => { if (busy) event.preventDefault(); });

if (!supported) {
  $('#unsupported').hidden = false;
  show('idle', 'This browser cannot flash. Use Chrome or Edge on a computer.');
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
