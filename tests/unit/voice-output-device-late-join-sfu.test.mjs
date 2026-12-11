// Regression: an output-device switch reached only the elements in
// remoteStreams at switch time.
//
// Two elements fell outside that enumeration. (1) The SFU session's
// audio element (`voice-audio-sfu-audio`, created by _addRemoteAudio
// from the SFU ontrack path) is keyed in _sfuRemoteStreams, never in
// remoteStreams, so a speaker change during an SFU call silently left
// the audible element on the old device. (2) A peer joining (or
// rejoining within the same session) after the switch loop finished
// got a fresh element on the default sink via _addRemoteAudio, which
// never applied the device the user had already picked -- storage and
// the picker said "headset", that peer played on the defaults.
// Scalar/attribute assertions only -- no DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    Object.defineProperty(window.HTMLMediaElement.prototype, 'srcObject', {
        get() { return this._fakeSrcObject || null; },
        set(value) { this._fakeSrcObject = value; },
        configurable: true,
    });
    window.RTCPeerConnection = class {
        constructor() { this.signalingState = 'stable'; }
        addTrack() { return {}; }
        getSenders() { return []; }
        close() {}
        setConfiguration() {}
        async createOffer() { return { type: 'offer', sdp: 'x' }; }
        async setLocalDescription() {}
        async setRemoteDescription() {}
        addIceCandidate() {}
    };
    window.getAvatarColor = () => '#5865f2';
    window.showToast = () => {};
    window.AppState = {
        currentUser: { id: '7', username: 'me' },
        ws: null,
        channels: {},
    };
    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);
    const contentArea = window.document.createElement('div');
    contentArea.className = 'content-area';
    window.document.body.appendChild(contentArea);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm._setupVoiceUI();
    return { vm, window };
}

function addPeerElement(h, peerId) {
    const el = h.window.document.createElement('audio');
    el.id = `voice-audio-${peerId}`;
    h.window.document.body.appendChild(el);
    el._appliedSink = null;
    el._sinkCalls = [];
    el.setSinkId = (deviceId) => {
        el._sinkCalls.push(deviceId);
        el._appliedSink = deviceId;
        return Promise.resolve();
    };
    return el;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('output switch reaches the SFU audio element, not only remoteStreams peers', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    const peerEl = addPeerElement(h, 'peer-1');
    h.vm.remoteStreams.set('peer-1', {});
    const sfuEl = addPeerElement(h, 'sfu-audio');
    h.vm._sfuRemoteStreams.set('sfu-audio', {});

    await h.vm.setOutputDevice('headset');

    assert.equal(peerEl._appliedSink, 'headset', 'remote peer missed the switch');
    assert.equal(sfuEl._appliedSink, 'headset', 'SFU audio element missed the switch');
    assert.deepEqual(sfuEl._sinkCalls, ['headset']);
});

test('a peer joining after a completed switch inherits the chosen device', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    const peerEl = addPeerElement(h, 'peer-1');
    h.vm.remoteStreams.set('peer-1', {});

    // Elements _addRemoteAudio creates later inherit a prototype sink.
    h.window.HTMLMediaElement.prototype.setSinkId = function (deviceId) {
        this._appliedSink = deviceId;
        return Promise.resolve();
    };

    await h.vm.setOutputDevice('headset');
    assert.equal(peerEl._appliedSink, 'headset', 'present peer missed the switch');

    // Late join: ontrack registers the stream, then builds its element.
    h.vm.remoteStreams.set('peer-2', {});
    h.vm._addRemoteAudio('peer-2', {});
    await tick();

    const lateEl = h.window.document.getElementById('voice-audio-peer-2');
    assert.equal(lateEl._appliedSink, 'headset', 'late-joining peer stayed on the default sink');
});

test('a peer joining before any switch is left on the default sink', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    h.window.HTMLMediaElement.prototype.setSinkId = function (deviceId) {
        this._appliedSink = deviceId;
        return Promise.resolve();
    };

    h.vm.remoteStreams.set('peer-1', {});
    h.vm._addRemoteAudio('peer-1', {});
    await tick();

    const el = h.window.document.getElementById('voice-audio-peer-1');
    assert.equal(el._appliedSink, undefined, 'no switch yet, but a sink was forced');
});
