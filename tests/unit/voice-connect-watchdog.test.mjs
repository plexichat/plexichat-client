import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

// Joining voice is asynchronous in two hops: the client sends VOICE_CONNECT
// over the gateway and the server answers with VOICE_SERVER_UPDATE. Only that
// answer moved the panel off "Connecting...", so when the voice server (or the
// whole uplink) was unreachable the channel sat on "Connecting..." forever and
// held the microphone open. These tests pin the deadline that now ends it.

const source = fs.readFileSync(
  new URL('../../src/js/voice.js', import.meta.url),
  'utf8',
);

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function bootVoice() {
  const window = new Window();
  window.eval(source);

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
  window.document.body.innerHTML =
    '<span class="voice-status" id="voice-connection-status">Connecting...</span>';

  const vm = window.VoiceManager;
  vm.currentChannelId = 5;
  vm.VOICE_CONNECT_TIMEOUT_MS = 25;
  return { vm, sent, toasts, window };
}

test('a join the voice server never answers ends with an error, not a spinner', async () => {
  const { vm, sent, toasts, window } = bootVoice();
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  vm.localStream = { getTracks: () => tracks };

  vm._startConnectWatchdog();
  await sleep(80);

  const status = window.document.getElementById('voice-connection-status');
  assert.equal(status.textContent, 'Voice unavailable');
  assert.equal(status.className, 'voice-status failed');

  assert.equal(vm.currentChannelId, null, 'the channel was left looking joined');
  assert.ok(
    sent.some((m) => m.op === vm.OPCODES.VOICE_DISCONNECT),
    'no disconnect was sent for a join that never completed',
  );
  assert.ok(tracks.every((t) => t.stopped), 'the microphone was left open');
  assert.ok(
    toasts.some((t) => t.kind === 'error' && /voice server/i.test(t.message)),
    'the failure was not surfaced to the user',
  );
});

test('an acknowledged join clears the deadline', async () => {
  const { vm, sent, window } = bootVoice();

  vm._startConnectWatchdog();
  vm.handleVoiceServerUpdate({ peers: [], ice_servers: [] });

  const status = window.document.getElementById('voice-connection-status');
  assert.equal(status.textContent, 'Connected to voice server');

  await sleep(80);

  assert.equal(vm.currentChannelId, 5, 'a connected channel was torn down');
  assert.equal(
    sent.some((m) => m.op === vm.OPCODES.VOICE_DISCONNECT),
    false,
    'the watchdog fired after the server answered',
  );
});

test('cleanup disarms the deadline so it cannot hit the next join', async () => {
  const { vm, sent, window } = bootVoice();

  vm._startConnectWatchdog();
  vm._cleanup();
  assert.equal(vm._connectWatchdog, null);

  vm.currentChannelId = 9; // the next join
  await sleep(80);

  assert.equal(vm.currentChannelId, 9, 'a stale deadline tore down a later join');
  assert.equal(
    window.document.getElementById('voice-connection-status').textContent,
    'Connecting...',
  );
  assert.equal(
    sent.some((m) => m.op === vm.OPCODES.VOICE_DISCONNECT),
    false,
  );
});
