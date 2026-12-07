/**
 * Voice join attempt control - busy-state / anti-stacking assertions only.
 *
 * joinChannel() records `_joinInProgress` and paints a "Joining..." label, but
 * the flag was never read: a second click (or a second channel clicked in
 * quick succession) started another asynchronous join, firing a second
 * getUserMedia prompt and a second VOICE_CONNECT frame while the first was
 * still settling. The attempt control must stay busy until the in-flight
 * attempt resolves or rejects. Plain stubs + scalar/attribute assertions only
 * (no happy-dom, no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { voiceSource } from './support/voice-source.mjs';

function elementStub() {
    return {
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        dataset: {},
        style: {},
        setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
        addEventListener() {}, removeEventListener() {},
        appendChild() {}, remove() {},
        querySelector() { return null; }, querySelectorAll() { return []; },
        textContent: '', innerHTML: '', children: [],
    };
}

function boot(mediaImpl) {
    const toasts = [];
    const sent = [];
    let getUserMediaCalls = 0;
    let releaseMedia;
    const pending = new Promise((resolve) => { releaseMedia = resolve; });
    const impl = mediaImpl || (() => pending);

    const windowStub = {
        location: { hostname: 'chat.example.com', protocol: 'https:' },
        isSecureContext: true,
        showToast(message, type) { toasts.push({ message, type }); },
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
    const sandbox = {
        window: windowStub,
        // 'loading' skips init(); this test drives joinChannel directly.
        document: {
            readyState: 'loading',
            addEventListener() {}, removeEventListener() {},
            getElementById() { return null; },
            querySelector() { return null; },
            querySelectorAll() { return []; },
            createElement() { return elementStub(); },
            contains() { return false; },
        },
        navigator: {
            mediaDevices: {
                getUserMedia() {
                    getUserMediaCalls += 1;
                    return impl();
                },
            },
        },
        AppState: {
            ws: { readyState: 1, send(raw) { sent.push(raw); } },
            currentUser: { id: '7' },
            channels: {},
            currentServer: null,
        },
        PlexiAPI: { baseUrl: 'https://api.example.com', token: 't' },
        WebSocket: { OPEN: 1 },
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {},
        setInterval: () => 0, clearInterval() {},
        localStorage: { getItem() { return null; }, setItem() {} },
        CustomEvent: class {},
    };
    vm.runInNewContext(voiceSource(), sandbox);
    return {
        vm: windowStub.VoiceManager,
        toasts,
        sent,
        releaseMedia,
        getUserMediaCalls() { return getUserMediaCalls; },
    };
}

test('in-flight join keeps the control busy and ignores overlapping attempts', async () => {
    const h = boot();
    const first = h.vm.joinChannel('99'); // suspends on getUserMedia

    assert.equal(h.vm._joinInProgress, true, 'no busy state was recorded');
    assert.equal(h.vm._joiningChannelId, '99', 'joining channel was not recorded');
    assert.equal(h.getUserMediaCalls(), 1, 'first attempt did not ask for the mic');

    // Same-channel double click and a second channel clicked mid-join.
    h.vm.joinChannel('99');
    h.vm.joinChannel('88');
    assert.equal(h.getUserMediaCalls(), 1,
        'busy join control allowed a stacked getUserMedia prompt');
    assert.equal(h.vm._joiningChannelId, '99',
        'a later click hijacked the in-flight join');

    h.releaseMedia();
    await first;

    assert.equal(h.sent.length, 1, 'overlapping joins sent multiple VOICE_CONNECT frames');
    const frame = JSON.parse(h.sent[0]);
    assert.equal(frame.op, 20, 'the frame was not VOICE_CONNECT');
    assert.equal(frame.d.channel_id, '99', 'the wrong channel was joined');
    assert.equal(h.vm._joinInProgress, false, 'busy state stuck after the join settled');
    assert.equal(h.vm.currentChannelId, '99', 'the in-flight join did not connect');
});

test('rejected join announces an error toast and leaves a retry path', async () => {
    let n = 0;
    const h = boot(() => {
        n += 1;
        if (n === 1) {
            const err = new Error('permission denied');
            err.name = 'NotAllowedError';
            return Promise.reject(err);
        }
        return Promise.resolve({ getAudioTracks: () => [] });
    });

    await h.vm.joinChannel('77');

    assert.equal(h.getUserMediaCalls(), 1);
    assert.equal(h.vm._joinInProgress, false, 'busy state stuck after rejection');
    assert.equal(h.vm._joiningChannelId, null, 'joining id stuck after rejection');
    assert.equal(h.toasts.length, 1, 'rejected join did not announce an error');
    assert.equal(h.toasts[0].type, 'error', 'failure must use the assertive error toast type');
    assert.match(h.toasts[0].message, /Microphone access denied/);

    const before = h.sent.length;
    await h.vm.joinChannel('77'); // retry after the failed attempt settled
    assert.equal(h.getUserMediaCalls(), 2, 'retry after failure was blocked');
    assert.equal(h.vm.currentChannelId, '77', 'retry did not connect');
    assert.equal(h.sent.length, before + 1, 'retry did not send VOICE_CONNECT');
});
