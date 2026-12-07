import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

// A VOICE_ICE_CANDIDATE frame is a follow-up to an offer/answer that already
// created the peer. The old mesh path did
//   peerConnections.get(id) || _ensurePeerConnection(id)
// so a single signalling frame naming a peer we never negotiated with opened a
// fresh RTCPeerConnection. That publishes our local tracks, fires
// onnegotiationneeded and sends a VOICE_SDP_OFFER (with our ICE candidates /
// IP addresses) to a server-supplied user id -- an unsolicited WebRTC call and
// a network-metadata leak driven purely by an inbound frame. SDP answers
// already look up only; ICE candidates must fail closed the same way.

let created = 0;
const applied = [];

class FakePC {
    constructor() {
        created += 1;
        this.signalingState = 'stable';
        this.remoteDescription = { type: 'offer', sdp: 'v=0' };
        this.added = [];
    }
    addTrack() { return {}; }
    getSenders() { return []; }
    async addIceCandidate(c) {
        this.added.push(c);
        applied.push(c);
    }
    close() {}
}

function bootVoice() {
    created = 0;
    applied.length = 0;
    const window = new Window({ url: 'https://plexichat.example' });
    window.RTCPeerConnection = FakePC;
    window.RTCSessionDescription = class { constructor(init) { Object.assign(this, init); } };
    window.RTCIceCandidate = class { constructor(init) { Object.assign(this, init); } };
    window.eval(voiceSource());
    window.AppState = { currentUser: { id: '7' }, ws: null };
    const vm = window.VoiceManager;
    vm.currentChannelId = 'chan-1';
    return { vm, window };
}

test('an ICE candidate for an unknown peer must not create a peer connection', async () => {
    const { vm } = bootVoice();
    assert.equal(vm.peerConnections.size, 0, 'fixture starts with no peers');

    await vm.handleICECandidate({
        from_user_id: 'attacker-chosen-id',
        channel_id: 'chan-1',
        candidate: 'candidate:1 1 udp 1 127.0.0.1 5000 typ host',
        sdp_mid: 'audio',
        sdp_mline_index: 0,
    });

    assert.equal(created, 0, 'no RTCPeerConnection was constructed');
    assert.equal(vm.peerConnections.size, 0, 'no peer was opened for the unknown id');
    assert.equal(applied.length, 0, 'no candidate was applied to a non-existent peer');
});

test('an ICE candidate for an existing peer is still applied', async () => {
    const { vm } = bootVoice();
    const pc = new FakePC();
    vm.peerConnections.set('11', pc);
    created = 0; // only count peers the voice module itself opens

    await vm.handleICECandidate({
        from_user_id: '11',
        channel_id: 'chan-1',
        candidate: 'candidate:1 1 udp 1 127.0.0.1 5000 typ host',
        sdp_mid: 'audio',
        sdp_mline_index: 0,
    });

    assert.equal(applied.length, 1, 'the legitimate candidate reached the existing peer');
    assert.equal(applied[0].sdpMid, 'audio', 'the candidate fields are preserved');
    assert.equal(created, 0, 'no extra peer was created for the known id');
    assert.equal(pc.added.length, 1, 'the candidate landed on the pre-existing connection');
});
