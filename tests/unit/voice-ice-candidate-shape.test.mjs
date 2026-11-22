import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// ICE candidate frames were fed to RTCIceCandidate unchecked: a huge candidate
// string, an object sdpMid, or a negative line index all reached WebRTC. They
// are now shape- and size-checked first.

const added = [];

class FakePC {
    constructor() {
        this.remoteDescription = { type: 'offer', sdp: 'v=0' };
    }
    addTrack() { return {}; }
    getSenders() { return []; }
    async addIceCandidate(c) { added.push(c); }
    close() {}
}

function bootVoice() {
    added.length = 0;
    const window = new Window();
    window.RTCPeerConnection = FakePC;
    window.RTCSessionDescription = class { constructor(init) { Object.assign(this, init); } };
    window.RTCIceCandidate = class { constructor(init) { Object.assign(this, init); } };
    window.eval(voiceSource());
    window.AppState = { currentUser: { id: '7' }, ws: null };
    const vm = window.VoiceManager;
    vm.currentChannelId = 5;
    vm.peerConnections.set('11', new FakePC());
    return { vm, window };
}

test('an oversized candidate is rejected', async () => {
    const { vm } = bootVoice();
    await vm.handleICECandidate({ from_user_id: '11', candidate: 'x'.repeat(5000) });
    assert.equal(added.length, 0);
});

test('a malformed sdpMid or line index is rejected', async () => {
    const { vm } = bootVoice();
    await vm.handleICECandidate({ from_user_id: '11', candidate: 'candidate:1', sdp_mid: { x: 1 } });
    await vm.handleICECandidate({ from_user_id: '11', candidate: 'candidate:1', sdp_mline_index: -4 });
    assert.equal(added.length, 0);
});

test('a normal candidate and the end-of-candidates signal are accepted', async () => {
    const { vm } = bootVoice();
    await vm.handleICECandidate({
        from_user_id: '11',
        candidate: 'candidate:1 1 udp 1 127.0.0.1 5000 typ host',
        sdp_mid: 'audio',
        sdp_mline_index: 0,
    });
    await vm.handleICECandidate({ from_user_id: '11', candidate: '' });
    assert.equal(added.length, 2);
    assert.equal(added[0].sdpMid, 'audio');
});
