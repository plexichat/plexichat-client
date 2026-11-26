import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// SDP frames from the gateway used to be handed to RTCSessionDescription
// unchecked: a bogus `type` or a multi-megabyte `sdp` string reached WebRTC.
// Only real SDP types with a bounded string are accepted now.

const applied = [];

class FakePC {
    constructor() {
        this.signalingState = 'stable';
        this.remote = null;
        this.senders = [];
    }
    addTrack(t) { this.senders.push(t); return {}; }
    getSenders() { return []; }
    async setRemoteDescription(desc) { this.remote = desc; applied.push(desc); }
    async setLocalDescription() {}
    async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
    close() {}
}

function bootVoice() {
    applied.length = 0;
    const window = new Window();
    window.RTCPeerConnection = FakePC;
    window.RTCSessionDescription = class { constructor(init) { Object.assign(this, init); } };
    window.RTCIceCandidate = class { constructor(init) { Object.assign(this, init); } };
    window.eval(voiceSource());
    window.AppState = { currentUser: { id: '7' }, ws: null };
    const vm = window.VoiceManager;
    vm.currentChannelId = 5;
    return { vm, window };
}

test('an offer with an unknown type is rejected before WebRTC', async () => {
    const { vm } = bootVoice();
    await vm.handleSDPOffer({ from_user_id: '11', type: 'javascript:alert(1)', sdp: 'v=0' });
    assert.equal(applied.length, 0);
});

test('an oversized SDP body is rejected', async () => {
    const { vm } = bootVoice();
    await vm.handleSDPOffer({ from_user_id: '11', type: 'offer', sdp: 'v=0' + 'x'.repeat(300000) });
    assert.equal(applied.length, 0);
});

test('a non-string SDP answer is rejected', async () => {
    const { vm } = bootVoice();
    vm.currentChannelId = 5;
    vm.peerConnections.set('11', new FakePC());
    await vm.handleSDPAnswer({ from_user_id: '11', type: 'answer', sdp: { exploit: true } });
    assert.equal(applied.length, 0);
});

test('a well-formed offer is still applied', async () => {
    const { vm } = bootVoice();
    await vm.handleSDPOffer({ from_user_id: '11', type: 'offer', sdp: 'v=0\r\nm=audio 1 RTP' });
    assert.equal(applied.length, 1);
    assert.equal(applied[0].type, 'offer');
});
