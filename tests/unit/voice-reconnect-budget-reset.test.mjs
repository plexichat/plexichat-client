/**
 * Voice reconnect retry budget - unit test over the eval'd voice source.
 *
 * _peerReconnectAttempts is a consecutive-failure counter: _attemptReconnect
 * gives up on a peer after three tries. Nothing reset it when a reconnect
 * succeeded, so a long call that recovered three times dropped the peer for
 * good on the fourth blip even though every retry had worked. A 'connected'
 * peer connection must clear its own budget -- and only its own: a stale
 * handler from a replaced pc must not wipe the live connection's attempts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

class FakePC {
    constructor() {
        this.connectionState = 'new';
        this.signalingState = 'stable';
        this.closed = false;
    }
    addTrack() { return {}; }
    getSenders() { return []; }
    close() { this.closed = true; }
}

function bootVoice() {
    const window = new Window();
    window.RTCPeerConnection = FakePC;
    window.eval(voiceSource());
    window.AppState = { currentUser: { id: '7' }, ws: null };
    const vm = window.VoiceManager;
    vm.currentChannelId = 'chan-1';
    return { vm, window };
}

test('a recovered peer connection clears its reconnect budget', () => {
    const { vm } = bootVoice();
    const pc = vm._ensurePeerConnection('11');
    assert.ok(pc);
    vm._peerReconnectAttempts.set('11', 3);

    pc.connectionState = 'connected';
    pc.onconnectionstatechange();

    assert.equal(vm._peerReconnectAttempts.has('11'), false,
        'a successful reconnect must not count toward the next outage');
});

test('a stale connection cannot clear the live connection budget', () => {
    const { vm } = bootVoice();
    const stale = vm._ensurePeerConnection('11');
    vm.peerConnections.delete('11');
    const live = vm._ensurePeerConnection('11');
    assert.notEqual(stale, live);
    vm._peerReconnectAttempts.set('11', 2);

    stale.connectionState = 'connected';
    stale.onconnectionstatechange();
    assert.equal(vm._peerReconnectAttempts.get('11'), 2,
        'stale handler wiped the live connection attempts');

    live.connectionState = 'connected';
    live.onconnectionstatechange();
    assert.equal(vm._peerReconnectAttempts.has('11'), false);
});
