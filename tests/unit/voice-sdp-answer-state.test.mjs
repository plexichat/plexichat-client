import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

// A VOICE_SDP_ANSWER is a response to an offer THIS client sent. The SFU
// session already refuses an answer when no local offer is outstanding, but
// the mesh path applied one to any peer it found. A stale, replayed or
// spoofed answer could therefore overwrite a peer's negotiated session
// description and force its signalling state. The mesh path must use the
// same guard as the SFU path.

const source = voiceSource();

class FakePC {
  constructor() {
    this.signalingState = 'stable';
    this.remoteDescription = null;
    this.localDescription = null;
    this.setRemoteCalls = [];
    this.senders = [];
    this.closed = false;
  }

  addTrack(track) { this.senders.push(track); return {}; }
  getSenders() { return []; }
  async createAnswer() { return { type: 'answer', sdp: 'v=0\r\nlocal-answer' }; }

  async setLocalDescription(desc) {
    this.localDescription = desc;
    if (desc && desc.type === 'offer') this.signalingState = 'have-local-offer';
    else this.signalingState = 'stable';
  }

  async setRemoteDescription(desc) {
    this.setRemoteCalls.push(desc);
    // Model the browser's own state machine: an answer is only legal while
    // our offer is still out. The guard must keep us from even attempting
    // this call for a frame that arrived out of order.
    if (desc && desc.type === 'answer' && this.signalingState !== 'have-local-offer') {
      throw new Error(`InvalidStateError: cannot apply an answer in ${this.signalingState}`);
    }
    this.remoteDescription = desc;
    this.signalingState = desc && desc.type === 'offer' ? 'have-remote-offer' : 'stable';
  }

  async addIceCandidate() {}
  close() { this.closed = true; }
}

function bootVoice() {
  const window = new Window();
  window.RTCPeerConnection = FakePC;
  window.RTCSessionDescription = class { constructor(init) { Object.assign(this, init); } };
  window.RTCIceCandidate = class { constructor(init) { Object.assign(this, init); } };
  window.eval(source);

  const errors = [];
  const warns = [];
  window.console.error = (...args) => errors.push(args.join(' '));
  window.console.warn = (...args) => warns.push(args.join(' '));

  window.AppState = { currentUser: { id: '7' }, ws: null };
  const vm = window.VoiceManager;
  vm.currentChannelId = 'chan-1';
  return { vm, errors, warns };
}

test('an SDP answer with no local offer out is ignored, not applied', async () => {
  const { vm, errors, warns } = bootVoice();
  const pc = new FakePC();
  vm.peerConnections.set('11', pc);
  assert.equal(pc.setRemoteCalls.length === 0, true, 'fixture starts clean');

  await vm.handleSDPAnswer({
    from_user_id: '11',
    channel_id: 'chan-1',
    type: 'answer',
    sdp: 'v=0\r\nattacker-controlled',
  });

  assert.equal(pc.setRemoteCalls.length === 0, true,
    'an out-of-order answer must never reach setRemoteDescription');
  assert.equal(pc.remoteDescription === null, true,
    'the peer session description was not clobbered');
  assert.equal(errors.length === 0, true,
    'a stale answer must be ignored cleanly, not logged as a negotiation failure');
  assert.equal(warns.some((w) => w.indexOf('stale mesh SDP answer') !== -1), true,
    'the ignored frame was flagged');
});

test('an answer while a remote offer is pending is ignored', async () => {
  const { vm } = bootVoice();
  const pc = new FakePC();
  pc.signalingState = 'have-remote-offer';
  vm.peerConnections.set('11', pc);

  await vm.handleSDPAnswer({
    from_user_id: '11',
    channel_id: 'chan-1',
    type: 'answer',
    sdp: 'v=0\r\nstale',
  });

  assert.equal(pc.setRemoteCalls.length === 0, true,
    'an answer that belongs to a different negotiation was not applied');
  assert.equal(pc.remoteDescription === null, true,
    'the pending remote-offer session description was preserved');
});

test('an answer for a live local offer is still applied', async () => {
  const { vm, errors } = bootVoice();
  const pc = new FakePC();
  await pc.setLocalDescription({ type: 'offer', sdp: 'v=0\r\nlocal-offer' });
  vm.peerConnections.set('11', pc);

  await vm.handleSDPAnswer({
    from_user_id: '11',
    channel_id: 'chan-1',
    type: 'answer',
    sdp: 'v=0\r\nlegit-answer',
  });

  assert.equal(pc.setRemoteCalls.length === 1, true,
    'the legitimate answer reached WebRTC');
  assert.equal(pc.remoteDescription.sdp === 'v=0\r\nlegit-answer', true,
    'the answer SDP was applied');
  assert.equal(pc.signalingState === 'stable', true,
    'negotiation completed normally');
  assert.equal(errors.length === 0, true,
    'no spurious negotiation failure was logged');
});
