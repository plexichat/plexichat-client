/**
 * Voice connection status live region - plain-stub a11y regression test.
 *
 * The accepted-join path used to write "Connected to voice server" directly
 * into #voice-connection-status on every server acknowledgement (no dedupe,
 * no live-region semantics on a re-rendered node), and a successful leave
 * wrote nothing to the region. Both transitions now route through one pure
 * announcer with clear, deduplicated copy and idempotent role/live/atomic
 * writes. Scalar/attribute assertions only (no happy-dom, no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaMethods } from '../../src/js/voice/media.js';
import { createSessionMethods } from '../../src/js/voice/session.js';
import {
    VOICE_CONNECTION_MESSAGE,
    createVoiceConnectionAnnouncer,
} from '../../src/js/voice/media-permission.js';

// connection.js imports the app bootstrap, which reads `window` at module
// evaluation time. Give it a minimal stub before loading it, then each test's
// bootVm() replaces it with its own status stub.
globalThis.window = {
    showToast() {},
    addEventListener() {},
    location: { hash: '' },
};
globalThis.document = {
    getElementById() { return null; },
    addEventListener() {},
};
const { createConnectionMethods } = await import('../../src/js/voice/connection.js');

function statusStub() {
    const attrs = Object.create(null);
    return {
        textContent: '',
        className: 'voice-status',
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        setAttribute(name, value) { attrs[name] = value; },
    };
}

function bootVm() {
    const status = statusStub();
    globalThis.document = {
        getElementById(id) { return id === 'voice-connection-status' ? status : null; },
    };
    globalThis.window = { showToast() {} };
    const vm = {
        ...createMediaMethods(),
        currentChannelId: 'chan-1',
        OPCODES: { VOICE_DISCONNECT: 18 },
        _sendVoiceMessage() {},
        _clearConnectWatchdog() {},
        _resetVoiceDropAnnouncer() {},
        _updateVoiceParticipants() {},
        _updateVoiceUI() {},
        _cleanup() { this.currentChannelId = null; },
    };
    return { vm, status };
}

test('an accepted join announces clear copy into a polite status region', () => {
    const { vm, status } = bootVm();
    createSessionMethods().handleVoiceServerUpdate.call(vm, { peers: [], ice_servers: [] });
    assert.equal(status.textContent, VOICE_CONNECTION_MESSAGE.connected);
    assert.notEqual(status.textContent, 'Connected');
    assert.match(status.textContent, /voice server/i);
    assert.equal(status.className, 'voice-status connected');
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(status.getAttribute('aria-atomic'), 'true');
});

test('repeated acknowledgements dedupe and keep role/live semantics', () => {
    const { vm, status } = bootVm();
    const methods = createSessionMethods();
    for (let i = 0; i < 4; i += 1) {
        methods.handleVoiceServerUpdate.call(vm, { peers: [], ice_servers: [] });
    }
    assert.equal(status.textContent, VOICE_CONNECTION_MESSAGE.connected);
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(status.getAttribute('aria-atomic'), 'true');
});

test('a successful disconnect is announced once with clear copy', async () => {
    const { vm, status } = bootVm();
    const methods = createConnectionMethods();
    await methods.leaveChannel.call(vm);
    await methods.leaveChannel.call(vm);
    assert.equal(status.textContent, VOICE_CONNECTION_MESSAGE.disconnected);
    assert.notEqual(status.textContent, 'Connected');
    assert.match(status.textContent, /voice channel/i);
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(status.getAttribute('aria-atomic'), 'true');
});

test('the announcer dedupes identical states and restores semantics on a re-rendered region', () => {
    const first = statusStub();
    const announcer = createVoiceConnectionAnnouncer(first);
    assert.equal(announcer.announceConnected(), true);
    assert.equal(announcer.announceConnected(), false);
    assert.equal(first.textContent, VOICE_CONNECTION_MESSAGE.connected);

    const rerendered = statusStub();
    const fresh = createVoiceConnectionAnnouncer(rerendered);
    assert.equal(fresh.announceDisconnected(), true);
    assert.equal(rerendered.textContent, VOICE_CONNECTION_MESSAGE.disconnected);
    assert.equal(rerendered.getAttribute('role'), 'status');
    assert.equal(rerendered.getAttribute('aria-live'), 'polite');
    assert.equal(rerendered.getAttribute('aria-atomic'), 'true');
});
