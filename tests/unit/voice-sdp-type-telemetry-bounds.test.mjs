import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// Two signalling hardening regressions:
//  1. isValidVoiceSdp() checked only that `type` was *some* known SDP value,
//     ignoring the expected type implied by the opcode. An answer frame with
//     `type: 'offer'` (or a pranswer/rollback type) was applied with the wrong
//     type and could drive WebRTC's negotiation state machine into a bad state.
//  2. Telemetry written by the local stats poller bypassed the 128-peer cap,
//     and the per-call maps were never cleared on leave, so distinct peer ids
//     accumulated without limit across churn and sessions.

const applied = [];

class FakePC {
    constructor() {
        // A local offer is outstanding, so a legitimate remote answer would be
        // accepted here -- which is exactly why the type must be validated.
        this.signalingState = 'have-local-offer';
        this.senders = [];
        this.remoteDescription = { type: 'offer', sdp: 'v=0' };
    }
    addTrack(t) { this.senders.push(t); return {}; }
    getSenders() { return []; }
    async getStats() { return new Map(); }
    close() {}
    async setRemoteDescription(desc) { this.remote = desc; applied.push(desc); }
    async setLocalDescription() {}
    async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
    async addIceCandidate() {}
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
    vm.currentChannelId = 'chan-1';
    return { vm, window };
}

test('an SFU answer frame whose type says offer is rejected before WebRTC', async () => {
    const { vm } = bootVoice();
    // from_user_id === our own id routes this to the SFU session, whose state
    // would otherwise accept a remote answer.
    await vm.handleSDPAnswer({ from_user_id: '7', channel_id: 'chan-1', type: 'offer', sdp: 'v=0' });
    assert.equal(applied.length, 0, 'a wrong-typed SDP reached WebRTC');
});

test('provisional and rollback types are rejected on the answer path', async () => {
    const { vm } = bootVoice();
    for (const type of ['pranswer', 'rollback']) {
        await vm.handleSDPAnswer({ from_user_id: '7', channel_id: 'chan-1', type, sdp: 'v=0' });
    }
    assert.equal(applied.length, 0);
});

test('an offer frame whose type says answer is rejected before WebRTC', async () => {
    const { vm } = bootVoice();
    await vm.handleSDPOffer({ from_user_id: '11', channel_id: 'chan-1', type: 'answer', sdp: 'v=0' });
    assert.equal(applied.length, 0);
});

test('a correctly typed answer is still applied', async () => {
    const { vm } = bootVoice();
    await vm.handleSDPAnswer({ from_user_id: '7', channel_id: 'chan-1', type: 'answer', sdp: 'v=0' });
    assert.equal(applied.length, 1);
    assert.equal(applied[0].type, 'answer');
});

test('the local stats poller cannot grow the telemetry map past the cap', async () => {
    const { vm } = bootVoice();
    for (let i = 0; i < 400; i += 1) {
        vm.peerConnections.set(`peer-${i}`, new FakePC());
    }
    await vm._pollConnectionStats();
    assert.ok(vm._connectionQuality.size <= 128,
        `tracked ${vm._connectionQuality.size} peers through the polling path`);
});

test('removing a peer drops its telemetry entries', () => {
    const { vm } = bootVoice();
    vm._setPeerQuality('gone', { rtt: 1, packetLoss: 0, jitter: 0 });
    vm._peerReconnectAttempts.set('gone', 2);
    vm._removePeer('gone');
    assert.ok(!vm._connectionQuality.has('gone'));
    assert.ok(!vm._peerReconnectAttempts.has('gone'));
});

test('leaving the channel clears all per-call telemetry maps', () => {
    const { vm } = bootVoice();
    vm._setPeerQuality('a', { rtt: 1, packetLoss: 0, jitter: 0 });
    vm._peerReconnectAttempts.set('a', 2);
    vm._peerAudioElements.set('a', {});
    vm._cleanup();
    assert.equal(vm._connectionQuality.size, 0);
    assert.equal(vm._peerReconnectAttempts.size, 0);
    assert.equal(vm._peerAudioElements.size, 0);
});
