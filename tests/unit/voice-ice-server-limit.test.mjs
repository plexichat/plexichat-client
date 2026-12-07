import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// The voice API supplies the ICE (STUN/TURN) list that is handed to every
// RTCPeerConnection. It used to be assigned wholesale, so a hostile or broken
// response could inject hundreds of endpoints, non-ICE schemes, or malformed
// entries. The list is now bounded and scheme-checked before it reaches WebRTC.

function bootVoice() {
  const window = new Window();
  window.eval(voiceSource());
  window.AppState = { currentUser: { id: '7' }, ws: null };
  const vm = window.VoiceManager;
  return { vm, window };
}

test('a hostile ICE list is reduced to well-formed STUN/TURN entries', () => {
  const { vm } = bootVoice();
  vm.handleVoiceServerUpdate({
    ice_servers: [
      { urls: 'stun:stun.example.org:3478' },
      { urls: ['turn:turn.example.org:3478?transport=udp', 'https://evil.example/x'] },
      { urls: 'javascript:alert(1)' },
      { urls: 42 },
      null,
      { urls: 'turn:auth.example.org:3478', username: 'u', credential: 'c' },
    ],
  });

  const flat = vm.iceServers.flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]));
  assert.ok(flat.includes('stun:stun.example.org:3478'));
  assert.ok(flat.includes('turn:turn.example.org:3478?transport=udp'));
  assert.ok(!flat.some((u) => /^https?:/.test(u)), 'http(s) URL was not dropped');
  assert.ok(!flat.some((u) => /^javascript:/.test(u)), 'javascript: URL was not dropped');
  // Exact non-vacuity guard for the .every below: of the six hostile entries
  // only the stun entry, the turn entry (its https URL dropped), and the
  // authenticated turn entry survive; javascript:, non-string, and null drop.
  assert.equal(vm.iceServers.length, 3, 'exactly the three well-formed entries survive');
  assert.ok(vm.iceServers.every((s) => typeof s.urls === 'string' || Array.isArray(s.urls)));
});

test('the ICE list is capped so one response cannot flood every peer connection', () => {
  const { vm } = bootVoice();
  const many = [];
  for (let i = 0; i < 500; i += 1) many.push({ urls: `stun:s${i}.example.org:3478` });
  vm.handleVoiceServerUpdate({ ice_servers: many });
  assert.ok(vm.iceServers.length <= 16, `stored ${vm.iceServers.length} ICE servers`);
});

test('a malformed list keeps the existing fallback', () => {
  const { vm } = bootVoice();
  const fallback = vm.iceServers.slice();
  vm.handleVoiceServerUpdate({ ice_servers: 'not-an-array' });
  assert.deepEqual(vm.iceServers, fallback);
  vm.handleVoiceServerUpdate({ ice_servers: [{ urls: 'ftp://x/y' }] });
  assert.deepEqual(vm.iceServers, fallback);
});
