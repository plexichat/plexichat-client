import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// Signalling and telemetry frames are server-controlled. Only the
// VOICE_SERVER_UPDATE peer list used to be bounded; the presence, SDP and ICE
// paths opened an RTCPeerConnection for any id they were handed, so a stream of
// frames with distinct ids could exhaust memory/sockets. The quality map was
// similarly unbounded. Every path is now bounded at a single choke point.

class FakePC {
    constructor() {
        this.signalingState = 'stable';
        this.senders = [];
        this.closed = false;
        this.remoteDescription = { type: 'offer', sdp: 'v=0' };
    }
    addTrack(t) { this.senders.push(t); return {}; }
    getSenders() { return []; }
    close() { this.closed = true; }
    async setRemoteDescription(desc) { this.remoteDescription = desc; }
    async createAnswer() { return { type: 'answer', sdp: 'v=0\r\na' }; }
    async setLocalDescription() {}
    async addIceCandidate() {}
}

function bootVoice() {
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

test('presence frames cannot open an unbounded number of peer connections', () => {
    const { vm } = bootVoice();
    for (let i = 0; i < 500; i += 1) {
        vm.handleVoiceStateUpdate({ user_id: String(1000 + i), channel_id: 'chan-1' });
    }
    assert.ok(vm.peerConnections.size <= 64, `opened ${vm.peerConnections.size} peers`);
    assert.ok(vm.peers.size <= 64, `tracked ${vm.peers.size} peers`);
});

test('SDP and ICE frames cannot open an unbounded number of peer connections', async () => {
    const { vm } = bootVoice();
    for (let i = 0; i < 500; i += 1) {
        const id = String(2000 + i);
        await vm.handleSDPOffer({ from_user_id: id, channel_id: 'chan-1', type: 'offer', sdp: 'v=0' });
        await vm.handleICECandidate({ from_user_id: id, channel_id: 'chan-1', candidate: '' });
    }
    assert.ok(vm.peerConnections.size <= 64, `opened ${vm.peerConnections.size} peers`);
});

test('oversized and structured peer ids are refused on every ingress path', async () => {
    const { vm } = bootVoice();
    const huge = '9'.repeat(200);
    vm.handleVoiceStateUpdate({ user_id: huge, channel_id: 'chan-1' });
    vm.handleVoiceStateUpdate({ user_id: { exploit: true }, channel_id: 'chan-1' });
    await vm.handleSDPOffer({ from_user_id: huge, channel_id: 'chan-1', type: 'offer', sdp: 'v=0' });
    await vm.handleICECandidate({ from_user_id: huge, channel_id: 'chan-1', candidate: '' });
    assert.equal(vm.peerConnections.size, 0, 'a junk peer id opened a connection');
    assert.ok(!vm.peerConnections.has('undefined'), 'a missing id became a peer');
    assert.ok(!vm.peerConnections.has('[object Object]'), 'an object id became a peer');
});

test('signalling frames for a different channel are ignored', async () => {
    const { vm } = bootVoice();
    await vm.handleSDPOffer({ from_user_id: '11', channel_id: 'other-chan', type: 'offer', sdp: 'v=0' });
    await vm.handleICECandidate({ from_user_id: '12', channel_id: 'other-chan', candidate: '' });
    assert.equal(vm.peerConnections.size, 0, 'cross-channel frame opened a connection');
});

test('the quality telemetry map stays bounded', () => {
    const { vm } = bootVoice();
    for (let i = 0; i < 500; i += 1) {
        vm.handleQualityUpdate({ peer_id: String(3000 + i), rtt: 10 });
    }
    assert.ok(vm._connectionQuality.size <= 128, `tracked ${vm._connectionQuality.size} peers`);
});

test('well-formed frames still create a peer and record quality', async () => {
    const { vm } = bootVoice();
    vm.handleVoiceStateUpdate({ user_id: '42', channel_id: 'chan-1' });
    assert.equal(vm.peerConnections.size, 1);
    await vm.handleSDPOffer({ from_user_id: '43', channel_id: 'chan-1', type: 'offer', sdp: 'v=0' });
    assert.equal(vm.peerConnections.size, 2);
    vm.handleQualityUpdate({ peer_id: '42', rtt: 10 });
    assert.equal(vm._connectionQuality.get('42').rtt, 10);
});
