// Perf regression: voice presence ticks must not rebuild the participant strip.
//
// Every VOICE_STATE_UPDATE (mute/video toggles, peer joins/leaves, speaking and
// quality frames, connection-state changes) funnelled into
// _updateVoiceParticipants, which unconditionally did `container.innerHTML = ''`
// and rebuilt every row. A quiet call emitted many ticks a second, so the strip
// churned the DOM and wiped in-place speaking/volume/quality updates applied
// between ticks. The strip is now windowed (a bounded number of rows) and
// memoized on a single bounded render signature.
//
// These tests count real full rebuilds by intercepting the container's
// innerHTML setter, so they fail against the old always-rebuild implementation
// and pass only when unchanged ticks are short-circuited.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

class FakePC {
    constructor() {
        this.signalingState = 'stable';
        this.senders = [];
        this.closed = false;
    }
    addTrack(t) { this.senders.push(t); return {}; }
    getSenders() { return []; }
    close() { this.closed = true; }
    setConfiguration() {}
    async createOffer() { return { type: 'offer', sdp: 'x' }; }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    addIceCandidate() {}
}

function bootVoice(peerCount) {
    const window = new Window({ url: 'https://plexichat.example' });
    window.RTCPeerConnection = FakePC;
    let colorCalls = 0;
    window.getAvatarColor = () => { colorCalls += 1; return '#5865f2'; };
    window.AppState = {
        currentUser: { id: '7', username: 'me' },
        ws: null,
        channels: {},
    };

    // _setupVoiceUI inserts the panel before .user-panel when present.
    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);

    window.eval(voiceSource());
    const vm = window.VoiceManager;
    for (let i = 0; i < peerCount; i += 1) vm.remoteStreams.set(`peer-${i}`, {});
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();

    const container = window.document.getElementById('voice-participants');
    assert.ok(container, 'voice participant container exists');

    // happy-dom defines innerHTML somewhere up the prototype chain; find the
    // real setter so the probe can forward to it.
    let desc;
    for (let p = container; p; p = Object.getPrototypeOf(p)) {
        const d = Object.getOwnPropertyDescriptor(p, 'innerHTML');
        if (d && d.set) { desc = d; break; }
    }
    assert.ok(desc && desc.set, 'found the innerHTML setter');
    let rebuilds = 0;
    Object.defineProperty(container, 'innerHTML', {
        configurable: true,
        get() { return desc.get.call(this); },
        set(v) { rebuilds += 1; desc.set.call(this, v); },
    });

    return {
        vm,
        window,
        container,
        rebuilds: () => rebuilds,
        colorCalls: () => colorCalls,
    };
}

// A presence tick with no membership change: the same peer is named, the actor
// just flipped a self state. This is the hot path that used to rebuild the list.
function presenceTick(vm) {
    vm.handleVoiceStateUpdate({ channel_id: 'chan-1', user_id: 'peer-0', self_mute: false });
}

test('repeated presence ticks render the strip only once', () => {
    const { vm, container, rebuilds, colorCalls } = bootVoice(3);

    for (let i = 0; i < 50; i += 1) presenceTick(vm);

    assert.equal(rebuilds(), 1, `rebuilt ${rebuilds()} times for 50 identical ticks`);
    assert.equal(colorCalls(), 4, 'one avatar colour per row, computed once');
    assert.equal(container.children.length, 4, 'local + 3 remote rows');
});

test('a membership change rebuilds exactly once more', () => {
    const { vm, container, rebuilds } = bootVoice(2);

    presenceTick(vm);
    assert.equal(rebuilds(), 1);

    vm.remoteStreams.set('peer-new', {});
    presenceTick(vm);
    assert.equal(rebuilds(), 2, 'one rebuild for the changed participant set');
    assert.equal(container.children.length, 4, 'local + 3 remote rows');
    // Still memoized after the change.
    presenceTick(vm);
    presenceTick(vm);
    assert.equal(rebuilds(), 2, 'unchanged ticks after the change are skipped');
});

test('the participant strip is windowed to a bounded number of rows', () => {
    const { vm, container, rebuilds } = bootVoice(200);

    presenceTick(vm);
    // One local row plus at most 64 remote rows; the old code rendered all 200.
    assert.ok(container.children.length <= 65, `rendered ${container.children.length} rows`);
    assert.equal(rebuilds(), 1);
    presenceTick(vm);
    assert.equal(rebuilds(), 1, 'large strips are memoized too');
});

test('local mute / ptt state changes invalidate the memo', () => {
    const { vm, container, rebuilds } = bootVoice(2);

    presenceTick(vm);
    assert.equal(rebuilds(), 1);
    assert.equal(container.querySelector('[data-voice-user="local"] .voice-participant-muted'), null);

    vm.isMuted = true;
    presenceTick(vm);
    assert.equal(rebuilds(), 2, 'mute is part of the render signature');
    assert.ok(container.querySelector('[data-voice-user="local"] .voice-participant-muted'));

    vm._pttMode = true;
    presenceTick(vm);
    assert.equal(rebuilds(), 3, 'ptt mode is part of the render signature');
    assert.ok(container.querySelector('[data-voice-user="local"] .voice-participant-ptt-hint'));
});

test('in-place speaking state survives presence ticks', () => {
    const { vm, container } = bootVoice(2);

    presenceTick(vm);
    const row = container.querySelector('[data-voice-user="peer-0"]');
    assert.ok(row);
    row.classList.add('speaking');

    presenceTick(vm);
    presenceTick(vm);
    assert.ok(
        container.querySelector('[data-voice-user="peer-0"]').classList.contains('speaking'),
        'a skipped render must not wipe updates applied between ticks',
    );
});

test('cleanup invalidates the memo so the next session renders fresh', () => {
    const { vm, rebuilds } = bootVoice(2);

    presenceTick(vm);
    assert.equal(rebuilds(), 1);

    vm._cleanup();
    vm.currentChannelId = 'chan-1';
    for (let i = 0; i < 2; i += 1) vm.remoteStreams.set(`peer-${i}`, {});
    presenceTick(vm);
    assert.equal(rebuilds(), 2, 'rejoining re-renders instead of reusing a stale strip');
});
