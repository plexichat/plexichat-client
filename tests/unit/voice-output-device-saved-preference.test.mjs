// Regression: the saved speaker preference was write-only for voice
// playback. The settings picker stores the choice under
// `plexichat-voice-speaker` and shows it again on the next visit, and the
// saved microphone is honoured at capture time via _getAudioConstraints --
// but nothing ever read the saved speaker back. _outputDeviceId was only
// recorded by an in-session setOutputDevice() call, so after a reload (or
// any fresh VoiceManager) every peer joining the call -- mesh or SFU --
// played on the default sink while the picker named the saved headset,
// until the user happened to re-pick the same speaker.
//
// _addRemoteAudio now seeds _outputDeviceId from storage the first time a
// peer element is created in a session that has not seen a switch yet. An
// explicit in-session switch to the default ('' recorded) must not
// resurrect the saved value. Scalar assertions only -- no DOM deep diffs.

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
    // Elements _addRemoteAudio creates inherit this prototype sink.
    window.HTMLMediaElement.prototype.setSinkId = function (deviceId) {
        this._appliedSink = deviceId;
        this._sinkCalls = [...(this._sinkCalls || []), deviceId];
        return Promise.resolve();
    };
    return { vm, window };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// The voice-source harness stubs readStorage to always miss; swap in a
// storage that remembers the speaker the settings picker saved last visit.
function saveSpeaker(h, deviceId) {
    h.window.readStorage = (key, fallback = null) =>
        key === 'plexichat-voice-speaker' ? deviceId : fallback;
}

test('a peer joining a fresh session inherits the saved speaker preference', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    saveSpeaker(h, 'headset');

    // No setOutputDevice call this session: the peer simply joins.
    h.vm.remoteStreams.set('peer-1', {});
    h.vm._addRemoteAudio('peer-1', {});
    await tick();

    const el = h.window.document.getElementById('voice-audio-peer-1');
    assert.equal(el._appliedSink, 'headset', 'late peer stayed on the default sink despite the saved speaker');
});

test('the SFU audio element of a fresh session inherits the saved speaker', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    saveSpeaker(h, 'headset');

    h.vm._sfuRemoteStreams.set('sfu-audio', {});
    h.vm._addRemoteAudio('sfu-audio', {});
    await tick();

    const el = h.window.document.getElementById('voice-audio-sfu-audio');
    assert.equal(el._appliedSink, 'headset', 'SFU element stayed on the default sink despite the saved speaker');
});

test('an explicit switch to the default device is not overridden by the saved speaker', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    saveSpeaker(h, 'headset');

    await h.vm.setOutputDevice('');

    h.vm.remoteStreams.set('peer-1', {});
    h.vm._addRemoteAudio('peer-1', {});
    await tick();

    const el = h.window.document.getElementById('voice-audio-peer-1');
    assert.equal(el._appliedSink, undefined, 'saved speaker resurrected after an explicit default switch');
});
