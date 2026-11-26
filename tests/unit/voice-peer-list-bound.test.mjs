import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// VOICE_SERVER_UPDATE carried the peer list straight into _ensurePeerConnection,
// so one frame could create an unbounded number of RTCPeerConnections (memory
// and socket exhaustion) and carry arbitrary junk ids. The list is now bounded,
// de-duplicated and shape-checked, and the session id is length-capped.

class FakePC {
    constructor() {
        this.signalingState = 'stable';
        this.senders = [];
        this.closed = false;
    }
    addTrack(t) { this.senders.push(t); return {}; }
    getSenders() { return []; }
    close() { this.closed = true; }
}

function bootVoice() {
    const window = new Window();
    window.RTCPeerConnection = FakePC;
    window.eval(voiceSource());
    window.AppState = { currentUser: { id: '7' }, ws: null };
    return { vm: window.VoiceManager, window };
}

test('a huge peer list is capped before connections are opened', () => {
    const { vm } = bootVoice();
    const peers = [];
    for (let i = 0; i < 500; i += 1) peers.push(String(1000 + i));
    vm.handleVoiceServerUpdate({ peers });
    assert.ok(vm.peerConnections.size <= 64, `opened ${vm.peerConnections.size} peers`);
});

test('malformed and duplicate peer ids are ignored', () => {
    const { vm } = bootVoice();
    vm.handleVoiceServerUpdate({
        peers: ['11', '11', '', null, {}, 'x'.repeat(200), 12, '13'],
        session_id: 'y'.repeat(5000),
    });
    const ids = [...vm.peerConnections.keys()];
    assert.ok(ids.includes('11') && ids.includes('12') && ids.includes('13'));
    assert.equal(ids.filter((id) => id === '11').length, 1, 'duplicate id opened twice');
    assert.ok(!ids.some((id) => id.length > 64), 'oversized id was accepted');
    assert.equal(vm.voiceSessionId, undefined, 'oversized session id was stored');
});

test('a well-formed update still connects the peers', () => {
    const { vm } = bootVoice();
    vm.handleVoiceServerUpdate({ peers: ['21', '22'], session_id: 'sess-1' });
    assert.equal(vm.peerConnections.size, 2);
    assert.equal(vm.voiceSessionId, 'sess-1');
});
