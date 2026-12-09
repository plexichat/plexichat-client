/**
 * Voice join cancellation - scalar assertions only (plain stubs, no DOM diff).
 *
 * During a pending join (ICE fetch / microphone prompt) the voice panel is
 * already visible with its Disconnect button, but leaveChannel() early-returned
 * whenever `currentChannelId` was still null -- which it always is until the
 * mic prompt resolves. Clicking Disconnect mid-join therefore did nothing and,
 * once the prompt resolved, the user was joined to the channel anyway.
 * A leave requested while a join is in flight must cancel that join: no
 * VOICE_CONNECT frame, no live microphone tracks, and a clean retry afterwards.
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

function fakeStream() {
    const track = {
        kind: 'audio',
        enabled: true,
        stopped: 0,
        stop() { this.stopped += 1; },
    };
    return {
        track,
        getAudioTracks() { return [track]; },
        getTracks() { return [track]; },
        getVideoTracks() { return []; },
    };
}

function boot(mediaImpl) {
    const toasts = [];
    const sent = [];
    let currentImpl = mediaImpl;
    let getUserMediaCalls = 0;

    const windowStub = {
        location: { hostname: 'chat.example.com', protocol: 'https:' },
        isSecureContext: true,
        showToast(message, type) { toasts.push({ message, type }); },
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
    const sandbox = {
        window: windowStub,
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
                    return currentImpl();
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
        manager: windowStub.VoiceManager,
        toasts,
        sent,
        setMediaImpl(fn) { currentImpl = fn; },
        getUserMediaCalls() { return getUserMediaCalls; },
    };
}

test('leaving during a pending join cancels it instead of joining anyway', async () => {
    let releaseMedia;
    const pending = new Promise((resolve) => { releaseMedia = resolve; });
    const stream = fakeStream();
    const h = boot(() => pending);

    const joining = h.manager.joinChannel('99');
    // Let the join run up to the getUserMedia await (ICE fetch stub throws and
    // is caught by its own handler, as in the join-busy test).
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(h.manager._joinInProgress, true, 'join never entered the in-flight state');
    assert.equal(h.getUserMediaCalls(), 1, 'join never asked for the microphone');

    await h.manager.leaveChannel();
    assert.equal(h.manager._joinCancelRequested, true,
        'a leave during the join was not recorded as a cancellation');

    releaseMedia(stream);
    await joining;

    assert.equal(h.sent.length, 0, 'cancelled join still sent a VOICE_CONNECT frame');
    assert.equal(h.manager.currentChannelId, null, 'cancelled join still entered the channel');
    assert.equal(h.manager.localStream, null, 'cancelled join kept the microphone stream');
    assert.equal(stream.track.stopped, 1, 'cancelled join left the microphone track live');
    assert.equal(h.manager._joinInProgress, false, 'join busy state stuck after cancellation');
    assert.equal(h.manager._joiningChannelId, null, 'joining channel stuck after cancellation');
    assert.equal(h.toasts.length, 0, 'cancelled join announced a toast as if it settled normally');
});

test('a cancelled join leaves a clean retry path', async () => {
    let releaseMedia;
    const pending = new Promise((resolve) => { releaseMedia = resolve; });
    const h = boot(() => pending);

    const joining = h.manager.joinChannel('77');
    await Promise.resolve();
    await Promise.resolve();
    await h.manager.leaveChannel();
    releaseMedia(fakeStream());
    await joining;
    assert.equal(h.manager.currentChannelId, null);

    h.setMediaImpl(() => Promise.resolve(fakeStream()));
    await h.manager.joinChannel('77');

    assert.equal(h.manager.currentChannelId, '77', 'retry after a cancelled join did not connect');
    assert.equal(h.sent.length, 1, 'retry did not send exactly one VOICE_CONNECT');
    assert.equal(JSON.parse(h.sent[0]).op, 20, 'retry frame was not VOICE_CONNECT');
});

test('leaving with no join in flight and no channel stays a harmless no-op', async () => {
    const h = boot(() => Promise.resolve(fakeStream()));

    await h.manager.leaveChannel();

    assert.equal(h.sent.length, 0, 'no-op leave sent a frame');
    assert.equal(h.toasts.length, 0, 'no-op leave announced a toast');
    assert.equal(h.manager.currentChannelId, null);
});

test('leaving after a completed join still disconnects normally', async () => {
    const h = boot(() => Promise.resolve(fakeStream()));

    await h.manager.joinChannel('55');
    assert.equal(h.manager.currentChannelId, '55');
    assert.equal(h.sent.length, 1);
    assert.equal(JSON.parse(h.sent[0]).op, 20, 'join frame was not VOICE_CONNECT');

    await h.manager.leaveChannel();

    assert.equal(JSON.parse(h.sent[1]).op, 21, 'leave did not send VOICE_DISCONNECT');
    assert.equal(JSON.parse(h.sent[1]).d.channel_id, '55', 'disconnect named the wrong channel');
    assert.equal(h.manager.currentChannelId, null, 'leave did not clear the channel');
});
