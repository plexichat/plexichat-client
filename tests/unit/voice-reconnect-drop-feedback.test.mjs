/**
 * Voice connection-drop feedback - plain-stub unit test (no happy-dom).
 *
 * A peer whose RTCPeerConnection reaches `failed`/`disconnected` is retried up
 * to three times. When all retries were exhausted the old code only wrote a
 * console warning and removed the peer: the status live region still read
 * "Connected to voice server" and no announced error reached the user -- a
 * silent dead state. The terminal drop must announce one actionable message,
 * while the retries in between must stay out of the live region.
 *
 * Every dependency is a plain stub object and every assertion is scalar or
 * attribute-based (no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaMethods } from '../../src/js/voice/media.js';
import { createSessionMethods } from '../../src/js/voice/session.js';
import {
    createVoiceDropAnnouncer,
    VOICE_DROP_MESSAGE,
} from '../../src/js/voice/media-permission.js';

function statusStub() {
    const attrs = Object.create(null);
    return {
        textContent: 'Connected to voice server',
        className: 'voice-status',
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        setAttribute(name, value) { attrs[name] = value; },
    };
}

function failedPeer(state) {
    return { connectionState: state, close() {} };
}

function bootVm(toasts) {
    const status = statusStub();
    globalThis.document = {
        getElementById(id) { return id === 'voice-connection-status' ? status : null; },
    };
    globalThis.window = {
        showToast(message, kind) { toasts.push({ message, kind }); },
    };
    const vm = {
        ...createMediaMethods(),
        currentChannelId: 'chan-1',
        peerConnections: new Map(),
        peers: new Set(),
        remoteStreams: new Map(),
        _peerReconnectAttempts: new Map(),
        OPCODES: { VOICE_SDP_OFFER: 22 },
        _sendVoiceMessage() {},
        _clearConnectWatchdog() {},
        _ensurePeerConnection() { return null; },
        _sanitizePeerId(id) { return String(id); },
        _removePeer(id) { this.peerConnections.delete(id); this.peers.delete(id); },
        _updateVoiceParticipants() {},
    };
    return { vm, status };
}

function exhaust(vm, peerId) {
    vm.peerConnections.set(peerId, failedPeer('failed'));
    vm._peerReconnectAttempts.set(peerId, 3);
}

test('an exhausted reconnect announces one actionable message through the status live region', async () => {
    const toasts = [];
    const { vm, status } = bootVm(toasts);
    exhaust(vm, 'peer-1');

    await vm._attemptReconnect();

    assert.equal(status.textContent, VOICE_DROP_MESSAGE);
    assert.equal(status.textContent.indexOf('Rejoin') !== -1, true, 'message has no next step');
    assert.equal(status.className, 'voice-status failed');
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(status.getAttribute('aria-atomic'), 'true');
    assert.equal(toasts.length, 1, 'no announced error toast');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(toasts[0].message, VOICE_DROP_MESSAGE);
});

test('auto-reconnect attempts and repeated failed peers never spam the live region', async () => {
    const toasts = [];
    const { vm, status } = bootVm(toasts);

    // In-flight retries are progress: they must not write to the live region.
    vm.peerConnections.set('retrying', failedPeer('disconnected'));
    await vm._attemptReconnect();
    assert.equal(status.textContent, 'Connected to voice server');
    assert.equal(toasts.length, 0);
    assert.equal(vm._peerReconnectAttempts.get('retrying'), 1);

    // Several peers exhausting at once (or repeated state-change frames)
    // produce exactly one announcement.
    exhaust(vm, 'peer-a');
    exhaust(vm, 'peer-b');
    await vm._attemptReconnect();
    await vm._attemptReconnect();
    assert.equal(status.textContent, VOICE_DROP_MESSAGE);
    assert.equal(toasts.length, 1, 'the drop was announced more than once');
});

test('a fresh acknowledgement allows a later drop to be announced again', async () => {
    const toasts = [];
    const { vm, status } = bootVm(toasts);
    exhaust(vm, 'peer-1');
    await vm._attemptReconnect();
    assert.equal(toasts.length, 1);

    // The server acknowledged a healthy session: the one-shot flag is cleared.
    createSessionMethods().handleVoiceServerUpdate.call(vm, { peers: [], ice_servers: [] });

    exhaust(vm, 'peer-2');
    await vm._attemptReconnect();
    assert.equal(toasts.length, 2, 'a later drop was suppressed by a stale flag');
    assert.equal(status.textContent, VOICE_DROP_MESSAGE);
});

test('the announcer needs no real DOM and dedupes identical copy', () => {
    const region = statusStub();
    const messages = [];
    const announcer = createVoiceDropAnnouncer(region, (m, k) => messages.push(m + '|' + k));

    for (let i = 0; i < 5; i += 1) announcer.noteAttempt();
    assert.equal(region.textContent, 'Connected to voice server', 'attempts wrote to the live region');

    assert.equal(announcer.announceDrop(), true);
    assert.equal(announcer.announceDrop(), false);
    assert.equal(region.textContent, VOICE_DROP_MESSAGE);
    assert.equal(messages.length, 1);
    assert.equal(messages[0], VOICE_DROP_MESSAGE + '|error');

    announcer.reset();
    assert.equal(region.textContent, '');
    assert.equal(announcer.announceDrop(), true);
    assert.equal(messages.length, 2);
});
