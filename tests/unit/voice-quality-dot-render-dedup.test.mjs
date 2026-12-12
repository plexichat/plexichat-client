// Perf regression: the voice participant quality dot was rewritten on every
// quality frame and every 5s local stats poll. Those fan into
// _updateParticipantQuality, which unconditionally wrote style.background and
// three attributes even when the colour bucket (and therefore every painted
// value) was unchanged. A quiet call emitted many frames a second, so the dot
// churned the same four writes over and over. The dot is a pure function of the
// colour bucket; an identical repaint must write nothing. This test counts
// style/attribute writes (scalars only) and never deep-diffs happy-dom nodes.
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

function boot() {
    const window = new Window({ url: 'https://plexichat.example' });
    window.RTCPeerConnection = FakePC;
    window.getAvatarColor = () => '#5865f2';
    window.AppState = {
        currentUser: { id: '7', username: 'me' },
        ws: null,
        channels: {},
    };
    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm.remoteStreams.set('peer-0', {});
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    vm._updateVoiceParticipants();
    const dot = window.document.querySelector('[data-voice-user="peer-0"] .voice-quality-dot');
    assert.ok(dot, 'quality dot mounted');

    // Count real writes by wrapping the declaration. happy-dom exposes style
    // properties as proxied data properties, so there is no accessor to
    // redefine; a Proxy over dot.style observes every assignment instead.
    let writes = 0;
    const style = dot.style;
    const countedStyle = new Proxy(style, {
        set(target, prop, value) {
            if (prop === 'background') writes += 1;
            target[prop] = value;
            return true;
        },
        get(target, prop) {
            const value = Reflect.get(target, prop);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
    assert.equal(typeof style.background, 'string', 'the dot carries a live style declaration');
    Object.defineProperty(dot, 'style', { configurable: true, get: () => countedStyle });
    let saDesc;
    for (let p = dot; p; p = Object.getPrototypeOf(p)) {
        const d = Object.getOwnPropertyDescriptor(p, 'setAttribute');
        if (typeof d?.value === 'function') { saDesc = d; break; }
    }
    assert.ok(saDesc, 'setAttribute found');
    Object.defineProperty(dot, 'setAttribute', {
        configurable: true,
        // happy-dom's style setter writes through setAttribute('style', ...);
        // that is already counted by the background interceptor above, so do
        // not double-count it here.
        value(name, value) {
            if (name !== 'style') writes += 1;
            return saDesc.value.call(this, name, value);
        },
    });

    return {
        window,
        vm,
        dot,
        writes: () => writes,
        quality: (rtt, packetLoss = 0) =>
            vm._connectionQuality.set('peer-0', { rtt, packetLoss, jitter: 1 }),
        paint: () => vm._updateParticipantQuality('peer-0'),
    };
}

test('an unchanged quality bucket does not rewrite the dot', () => {
    const h = boot();
    h.quality(10, 0);
    h.paint();
    assert.equal(h.writes(), 4, 'first paint writes background + 3 attributes');
    assert.equal(h.dot.style.background, 'green');

    // Frames with slightly different numbers but the same rendered bucket are
    // the hot path; none of them may rewrite either the style or the attributes.
    h.quality(12, 0);
    h.paint();
    h.quality(18, 1);
    h.paint();
    h.quality(10, 0);
    h.paint();
    assert.equal(h.writes(), 4, 'identical repaints write nothing');
    assert.equal(h.dot.getAttribute('aria-label'), 'Connection quality: Good');
});

test('a colour-bucket transition repaints exactly once', () => {
    const h = boot();
    h.quality(10, 0);
    h.paint();
    assert.equal(h.writes(), 4);

    h.quality(200, 10); // red bucket
    h.paint();
    assert.equal(h.writes(), 8, 'poor transition repaints once');
    assert.equal(h.dot.style.background, 'red');
    assert.equal(h.dot.getAttribute('aria-label'), 'Connection quality: Poor');
    h.paint();
    assert.equal(h.writes(), 8, 'unchanged poor frames are skipped');

    h.quality(80, 0); // yellow bucket
    h.paint();
    assert.equal(h.writes(), 12, 'fair transition repaints once');
    assert.equal(h.dot.style.background, 'yellow');
    assert.equal(h.dot.getAttribute('aria-label'), 'Connection quality: Fair');
});

test('externally cleared attributes force a full repaint', () => {
    const h = boot();
    h.quality(10, 0);
    h.paint();
    assert.equal(h.writes(), 4);

    // Simulate a rebuilt surface: drop the painted aria-label without going
    // through the intercepted setAttribute counter.
    h.dot.removeAttribute('aria-label');
    h.paint();
    assert.equal(h.writes(), 8, 'a cleared node cannot reuse the memoized key');
    assert.equal(h.dot.getAttribute('aria-label'), 'Connection quality: Good');
});
