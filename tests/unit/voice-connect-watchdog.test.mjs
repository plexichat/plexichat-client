import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// Joining voice is asynchronous in two hops: the client sends VOICE_CONNECT
// over the gateway and the server answers with VOICE_SERVER_UPDATE. Only that
// answer moved the panel off "Connecting...", so when the voice server (or the
// whole uplink) was unreachable the channel sat on "Connecting..." forever and
// held the microphone open. These tests pin the deadline that now ends it.
//
// Deterministic clock: the watchdog is armed with the bare `setTimeout` of the
// `window.eval`ed voice bundle, so Node's `mock.timers` (which patches the
// Node global) cannot intercept it -- that is why this suite used to
// `sleep(80)` against a 25 ms deadline, a margin a loaded runner could eat.
// Replacing `window.setTimeout`/`window.clearTimeout` after eval DOES
// intercept it: bare identifiers in the eval'd classic script resolve against
// the happy-dom window. `tick()` then fires timers synchronously, in due
// order, so the exact deadline boundary can be asserted with no real time.

const source = voiceSource();

const DEADLINE_MS = 25;

function installFakeClock(window) {
  let now = 0;
  let sequence = 0;
  const pending = new Map();

  window.setTimeout = (fn, ms, ...args) => {
    const handle = { id: ++sequence };
    const delay = Number(ms);
    pending.set(handle, {
      fn,
      args,
      due: now + (Number.isFinite(delay) && delay > 0 ? delay : 0),
      sequence,
    });
    return handle;
  };
  window.clearTimeout = (handle) => {
    pending.delete(handle);
  };

  return {
    tick(ms) {
      now += ms;
      // Fire every timer due at or before the new `now`, earliest first
      // (registration order breaks ties). Re-scan after each callback so
      // timers armed or cleared from inside a callback are honoured. The
      // iteration cap turns a self-rescheduling loop into a loud failure
      // instead of a hung suite.
      for (let fired = 0; ; fired += 1) {
        assert.ok(fired < 1000, 'fake clock: tick() fired 1000 timers without settling');
        let next = null;
        for (const [handle, timer] of pending) {
          if (timer.due > now) continue;
          if (
            next === null
            || timer.due < next.timer.due
            || (timer.due === next.timer.due && timer.sequence < next.timer.sequence)
          ) {
            next = { handle, timer };
          }
        }
        if (next === null) break;
        pending.delete(next.handle);
        next.timer.fn(...next.timer.args);
      }
    },
    pendingCount: () => pending.size,
  };
}

function bootVoice({ withStatus = true } = {}) {
  const window = new Window();
  window.eval(source);
  const clock = installFakeClock(window);

  const sent = [];
  const toasts = [];
  window.showToast = (message, kind) => toasts.push({ message, kind });
  window.AppState = {
    ws: {
      readyState: window.WebSocket.OPEN,
      send: (raw) => sent.push(JSON.parse(raw)),
    },
    currentUser: { id: '7' },
    channels: {},
    currentServer: null,
  };
  window.document.body.innerHTML = withStatus
    ? '<span class="voice-status" id="voice-connection-status">Connecting...</span>'
    : '';

  const vm = window.VoiceManager;
  vm.currentChannelId = 5;
  vm.VOICE_CONNECT_TIMEOUT_MS = DEADLINE_MS;
  return { vm, sent, toasts, window, clock };
}

const disconnects = (vm, sent) =>
  sent.filter((m) => m.op === vm.OPCODES.VOICE_DISCONNECT);

test('a join the voice server never answers ends with an error, not a spinner', () => {
  const { vm, sent, toasts, window, clock } = bootVoice();
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  vm.localStream = { getTracks: () => tracks };

  vm._startConnectWatchdog();
  assert.equal(clock.pendingCount(), 1, 'exactly one deadline timer is armed');

  // One millisecond before the deadline nothing may have happened yet.
  clock.tick(DEADLINE_MS - 1);
  const status = window.document.getElementById('voice-connection-status');
  assert.equal(status.textContent, 'Connecting...');
  assert.equal(vm.currentChannelId, 5);
  assert.equal(toasts.length, 0);
  assert.equal(disconnects(vm, sent).length, 0);
  assert.equal(tracks[0].stopped, false);

  clock.tick(1);

  assert.equal(status.textContent, 'Voice unavailable');
  assert.equal(status.className, 'voice-status failed');

  assert.equal(vm.currentChannelId, null, 'the channel was left looking joined');
  assert.equal(disconnects(vm, sent).length, 1,
    'exactly one disconnect must be sent for a join that never completed');
  assert.ok(tracks.every((t) => t.stopped), 'the microphone was left open');
  assert.equal(toasts.length, 1, 'the failure must be surfaced exactly once');
  assert.equal(toasts[0].kind, 'error');
  assert.match(toasts[0].message, /voice server/i);
  assert.equal(vm._connectWatchdog, null);
  assert.equal(clock.pendingCount(), 0, 'the fired deadline must not linger');
});

test('an acknowledged join clears the deadline', () => {
  const { vm, sent, window, clock } = bootVoice();

  vm._startConnectWatchdog();
  vm.handleVoiceServerUpdate({ peers: [], ice_servers: [] });

  // The acknowledgement disarms synchronously; no waiting is needed to see it.
  assert.equal(vm._connectWatchdog, null, 'the server answer must clear the watchdog');
  assert.equal(clock.pendingCount(), 0, 'the cleared deadline must leave no timer behind');

  const status = window.document.getElementById('voice-connection-status');
  assert.equal(status.textContent, 'Connected to voice server');

  clock.tick(DEADLINE_MS * 40);

  assert.equal(vm.currentChannelId, 5, 'a connected channel was torn down');
  assert.equal(disconnects(vm, sent).length, 0,
    'the watchdog fired after the server answered');
});

test('cleanup disarms the deadline so it cannot hit the next join', () => {
  const { vm, sent, window, clock } = bootVoice();

  vm._startConnectWatchdog();
  vm._cleanup();
  assert.equal(vm._connectWatchdog, null);
  assert.equal(clock.pendingCount(), 0);

  vm.currentChannelId = 9; // the next join
  clock.tick(DEADLINE_MS * 40);

  assert.equal(vm.currentChannelId, 9, 'a stale deadline tore down a later join');
  assert.equal(
    window.document.getElementById('voice-connection-status').textContent,
    'Connecting...',
  );
  assert.equal(disconnects(vm, sent).length, 0);
});

test('restarting the watchdog replaces the pending deadline instead of stacking', () => {
  const { vm, sent, toasts, window, clock } = bootVoice();

  vm._startConnectWatchdog();
  clock.tick(10);
  vm._startConnectWatchdog();
  assert.equal(clock.pendingCount(), 1, 'the first deadline must be replaced, not kept');

  // 24 ms after the restart (34 ms after the first start): the original
  // deadline would already have passed, the replacement must not have fired.
  clock.tick(DEADLINE_MS - 1);
  assert.equal(window.document.getElementById('voice-connection-status').textContent,
    'Connecting...');
  assert.equal(vm.currentChannelId, 5);

  clock.tick(1);
  assert.equal(window.document.getElementById('voice-connection-status').textContent,
    'Voice unavailable');
  assert.equal(disconnects(vm, sent).length, 1, 'a stacked deadline would disconnect twice');
  assert.equal(toasts.length, 1, 'a stacked deadline would toast twice');
});

test('a deadline that finds no current channel still surfaces, but sends no disconnect', () => {
  const { vm, sent, toasts, window, clock } = bootVoice();

  vm._startConnectWatchdog();
  vm.currentChannelId = null; // the user already left before the deadline
  clock.tick(DEADLINE_MS);

  const status = window.document.getElementById('voice-connection-status');
  assert.equal(status.textContent, 'Voice unavailable');
  assert.equal(status.className, 'voice-status failed');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].kind, 'error');
  assert.equal(disconnects(vm, sent).length, 0,
    'there is no channel to disconnect from');
  assert.equal(vm.currentChannelId, null);
});

test('a deadline with no status element still disconnects and surfaces', () => {
  const { vm, sent, toasts, clock } = bootVoice({ withStatus: false });

  vm._startConnectWatchdog();
  clock.tick(DEADLINE_MS); // must not throw on the missing element

  assert.equal(vm.currentChannelId, null, 'the channel was left looking joined');
  assert.equal(disconnects(vm, sent).length, 1);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].kind, 'error');
  assert.match(toasts[0].message, /voice server/i);
});
