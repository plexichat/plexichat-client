import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

// The server keeps ONE peer connection per user, and it can now start a
// renegotiation itself: when a producer is forwarded to a client that has
// already connected, the SFU pushes a VOICE_SDP_OFFER flagged
// `renegotiation`. That frame is addressed to the client itself, so it has to
// be answered on this client's own session with the server -- the per-peer
// mesh lookup (keyed by from_user_id) would find nothing and drop it.

const source = fs.readFileSync(
  new URL('../../src/js/voice.js', import.meta.url),
  'utf8',
);

class FakePC {
  constructor(config) {
    this.config = config;
    this.signalingState = 'stable';
    this.localDescription = null;
    this.remoteDescription = null;
    this.senders = [];
    this.closed = false;
    this.onicecandidate = null;
    this.ontrack = null;
    this.onnegotiationneeded = null;
    this.onconnectionstatechange = null;
  }

  addTrack(track) {
    this.senders.push(track);
    return {};
  }

  async createOffer() {
    return { type: 'offer', sdp: 'v=0\r\nsfu-offer' };
  }

  async createAnswer() {
    return { type: 'answer', sdp: 'v=0\r\nsfu-answer' };
  }

  async setLocalDescription(desc) {
    // Per spec, rollback is only legal while an offer of ours is out.
    if (desc && desc.type === 'rollback' && this.signalingState !== 'have-local-offer') {
      throw new Error(`InvalidStateError: cannot roll back in ${this.signalingState}`);
    }
    this.localDescription = desc;
    if (desc && desc.type === 'offer') this.signalingState = 'have-local-offer';
    else if (desc && desc.type === 'rollback') this.signalingState = 'stable';
    else this.signalingState = 'stable';
  }

  async setRemoteDescription(desc) {
    // An offer may only be applied while stable, an answer only while our
    // own offer is out. Anything else is an InvalidStateError in a browser.
    if (desc && desc.type === 'offer' && this.signalingState !== 'stable') {
      throw new Error(`InvalidStateError: cannot apply an offer in ${this.signalingState}`);
    }
    if (desc && desc.type === 'answer' && this.signalingState !== 'have-local-offer') {
      throw new Error(`InvalidStateError: cannot apply an answer in ${this.signalingState}`);
    }
    this.remoteDescription = desc;
    this.signalingState = desc && desc.type === 'offer' ? 'have-remote-offer' : 'stable';
  }

  async addIceCandidate() {}

  close() {
    this.closed = true;
  }
}

function makeWindow() {
  const window = new Window();
  window.RTCPeerConnection = FakePC;
  window.RTCSessionDescription = class {
    constructor(init) {
      Object.assign(this, init);
    }
  };
  window.RTCIceCandidate = class {
    constructor(init) {
      Object.assign(this, init);
    }
  };
  window.eval(source);
  return window;
}

function bootVoice(channelId = 5, userId = '7') {
  const window = makeWindow();
  const sent = [];
  window.AppState = {
    ws: { readyState: window.WebSocket.OPEN, send: (raw) => sent.push(JSON.parse(raw)) },
    currentUser: { id: userId },
  };
  const vm = window.VoiceManager;
  vm.currentChannelId = channelId;
  return { vm, sent, window };
}

test('a renegotiation frame is recognised as belonging to the SFU session', () => {
  const { vm } = bootVoice();

  assert.equal(vm._isSfuSessionMessage({ renegotiation: true }), true);
  assert.equal(vm._isSfuSessionMessage({ from_user_id: '7' }), true);
  assert.equal(vm._isSfuSessionMessage({ from_user_id: '99' }), false);
});

test('a server-initiated offer is answered on the SFU session', async () => {
  const { vm, sent } = bootVoice();

  await vm.handleSDPOffer({
    renegotiation: true,
    channel_id: 5,
    type: 'offer',
    sdp: 'v=0\r\nserver-offer',
  });

  assert.ok(vm._sfuSession, 'no SFU session was created');
  assert.equal(vm._sfuSession.remoteDescription.sdp, 'v=0\r\nserver-offer');
  assert.equal(vm._sfuSession.localDescription.type, 'answer');

  const answer = sent.find((m) => m.op === vm.OPCODES.VOICE_SDP_ANSWER);
  assert.ok(answer, 'no SDP answer was sent');
  // Outbound frames normalize snowflake ids to exact decimal strings.
  assert.equal(answer.d.channel_id, '5');
  assert.equal(answer.d.sdp, 'v=0\r\nsfu-answer');
});

test('a self-addressed offer is not routed through the mesh lookup', async () => {
  const { vm } = bootVoice();
  let meshLookup = 0;
  const original = vm._ensurePeerConnection;
  vm._ensurePeerConnection = (...args) => {
    meshLookup += 1;
    return original.apply(vm, args);
  };

  await vm.handleSDPOffer({ from_user_id: '7', type: 'offer', sdp: 'v=0\r\nx' });

  assert.equal(meshLookup, 0, 'a self-addressed offer was sent to the mesh path');
  assert.ok(vm._sfuSession, 'the SFU session did not handle the offer');
});

test('a self-addressed answer is applied to the SFU session', async () => {
  const { vm } = bootVoice();

  // An answer only makes sense against an offer of ours that is still out.
  const pc = vm._ensureSfuSession();
  await pc.setLocalDescription({ type: 'offer', sdp: 'v=0\r\nlocal' });

  await vm.handleSDPAnswer({ from_user_id: '7', type: 'answer', sdp: 'v=0\r\nans' });

  assert.ok(vm._sfuSession, 'no SFU session was created for the answer');
  assert.equal(vm._sfuSession.remoteDescription.sdp, 'v=0\r\nans');
  assert.equal(pc.signalingState, 'stable');
});

test('the SFU session publishes the local tracks', async () => {
  const { vm, window } = bootVoice();
  const mic = { kind: 'audio' };
  vm.localStream = { getAudioTracks: () => [mic] };

  const pc = vm._ensureSfuSession();

  assert.deepEqual(pc.senders, [mic]);
  assert.equal(vm._sfuSession, pc, 'the session was not cached');
  assert.ok(window.document, 'sanity');
});

test('back-to-back server offers are applied one at a time', async () => {
  const { vm, sent } = bootVoice();
  const pc = vm._ensureSfuSession();
  const applied = [];
  const original = pc.setRemoteDescription.bind(pc);
  pc.setRemoteDescription = async (desc) => {
    applied.push({ type: desc.type, state: pc.signalingState });
    return original(desc);
  };

  // The dispatcher does not await handleSDPOffer, so a second renegotiation
  // can start while the first answer is still being produced.
  await Promise.all([
    vm.handleSDPOffer({ renegotiation: true, type: 'offer', sdp: 'v=0\r\noffer-1' }),
    vm.handleSDPOffer({ renegotiation: true, type: 'offer', sdp: 'v=0\r\noffer-2' }),
  ]);

  const answers = sent.filter((m) => m.op === vm.OPCODES.VOICE_SDP_ANSWER);
  assert.equal(answers.length, 2, 'an offer arriving during another was dropped');
  assert.deepEqual(
    applied.map((a) => a.state),
    ['stable', 'stable'],
    'an offer was applied on top of another pending offer',
  );
  assert.equal(pc.remoteDescription.sdp, 'v=0\r\noffer-2');
  assert.equal(pc.signalingState, 'stable');
});

test('a stale SFU answer is ignored instead of surfacing as a failure', async () => {
  const { vm, window } = bootVoice();
  const errors = [];
  window.console.error = (...args) => errors.push(args);
  const pc = vm._ensureSfuSession();

  // No local offer is out, so this answer belongs to a rolled-back offer.
  await vm.handleSDPAnswer({ renegotiation: true, type: 'answer', sdp: 'v=0\r\nlate' });

  assert.equal(pc.remoteDescription, null, 'a stale answer was applied');
  assert.deepEqual(errors, [], 'a stale answer was reported as a negotiation failure');

  // The session still negotiates normally afterwards.
  await vm.handleSDPOffer({ renegotiation: true, type: 'offer', sdp: 'v=0\r\nnext' });
  assert.equal(pc.remoteDescription.sdp, 'v=0\r\nnext');
  assert.equal(pc.localDescription.type, 'answer');
});

test('cleanup closes the SFU session', () => {
  const { vm } = bootVoice();
  const pc = vm._ensureSfuSession();

  vm._cleanup();

  assert.equal(pc.closed, true, 'the SFU session was left open');
  assert.equal(vm._sfuSession, null);
  assert.equal(vm._sfuOfferChain, null, 'the offer chain outlived the session');
});
