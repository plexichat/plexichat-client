// Regression: the voice recorder must upload the clip as multipart.
//
// _sendVoiceRecording base64-encoded the recording and POSTed it to
// /features/voice-messages as a ``data:`` URL. The server's storage-URL
// validation rejects ``data:`` (SSRF/XSS hardening), so every send came back
// 400 and the message never arrived. The recorder now hands the raw Blob to
// PlexiAPI.uploadVoiceMessage, which uses the multipart endpoint.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

let lastRecorder = null;

class FakeMediaRecorder {
    constructor(stream) {
        this.stream = stream;
        this.state = 'inactive';
        this.ondataavailable = null;
        this.onstop = null;
        lastRecorder = this;
    }

    start() {
        this.state = 'recording';
    }

    stop() {
        this.state = 'inactive';
        if (typeof this.onstop === 'function') this.onstop();
    }
}

globalThis.MediaRecorder = FakeMediaRecorder;

const stream = { getTracks: () => [{ stop() {} }] };
Object.defineProperty(globalThis, 'navigator', {
    value: { mediaDevices: { getUserMedia: async () => stream } },
    configurable: true,
});

const calls = { upload: [], send: [] };
globalThis.PlexiAPI = {
    uploadVoiceMessage: async (...args) => {
        calls.upload.push(args);
        return { success: true };
    },
    sendVoiceMessage: async (...args) => {
        calls.send.push(args);
        return { success: true };
    },
};

const state = { currentChannel: { id: 'chan-voice-1' } };
globalThis.AppState = state;
window.AppState = state;

const toasts = [];
window.showToast = (message, type) => toasts.push({ message, type });

const voice = await import('../../src/js/features/voice/index.js');

test('a recording is uploaded as multipart, never as a data: URL', async () => {
    const windowStart = Date.now();
    await voice.showVoiceRecorder();
    assert.ok(lastRecorder, 'recording started');

    lastRecorder.ondataavailable({
        data: new Blob(['clip'], { type: 'audio/webm' }),
    });
    await voice._sendVoiceRecording();
    const windowEnd = Date.now();

    assert.equal(calls.send.length, 0, 'the data-URL endpoint is not used');
    assert.equal(calls.upload.length, 1, 'the multipart upload ran exactly once');

    const [conversationId, durationMs, blob] = calls.upload[0];
    assert.equal(conversationId, 'chan-voice-1');
    // A bare `typeof durationMs === 'number'` passes for -1, NaN, Infinity or
    // a wildly inflated duration. The value is the elapsed wall-clock window
    // between starting the recorder and sending, so pin it to that scalar
    // range instead of merely checking its type.
    assert.ok(
        Number.isInteger(durationMs) && durationMs >= 0 && durationMs <= windowEnd - windowStart,
        `durationMs must be the non-negative elapsed capture window, got ${durationMs}`,
    );
    assert.ok(blob instanceof Blob, 'the raw recording blob is uploaded');
    assert.equal(await blob.text(), 'clip');

    // No argument of any send may carry a data: URL.
    for (const args of [...calls.upload, ...calls.send]) {
        for (const arg of args) {
            if (typeof arg === 'string') {
                assert.ok(!arg.startsWith('data:'), 'no data: URL is sent');
            }
        }
    }

    await voice._stopVoiceRecording(true);
});
