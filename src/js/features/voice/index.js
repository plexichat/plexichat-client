/**
 * Voice recorder functionality
 * @module features/voice
 */

import { showToast } from '../utils.js';

let _voiceMediaRecorder = null;
let _voiceStartTime = null;
let _voiceChunks = [];
let _voiceTimerInterval = null;

// Hide the recorder panel without stranding focus. The panel is hidden (not
// removed) after Send, Cancel and a denied microphone request, but if one of
// its controls owned focus, hiding it drops keyboard and screen-reader users
// on <body> with no way back. Hand focus to the composer trigger that opened
// the recorder first.
function _hideRecorderPanel() {
    const panel = document.getElementById('voice-recorder-panel');
    if (!panel) return;
    const active = document.activeElement;
    const focusInside = !!(
        active &&
        typeof panel.contains === 'function' &&
        panel.contains(active)
    );
    panel.classList.add('hidden');
    document.getElementById('message-input-container')?.classList.remove('voice-recorder-open');
    if (!focusInside) return;
    const trigger = document.getElementById('voice-msg-btn');
    if (trigger && typeof trigger.focus === 'function') trigger.focus();
}

export async function showVoiceRecorder() {
    if (_voiceMediaRecorder?.state === 'recording') {
        await _stopVoiceRecording(false);
        _sendVoiceRecording().catch(err => console.warn('Voice send failed:', err));
        return;
    }

    let recorder = document.getElementById('voice-recorder-panel');
    if (!recorder) {
        recorder = document.createElement('div');
        recorder.id = 'voice-recorder-panel';
        recorder.className = 'voice-recorder-panel';
        recorder.innerHTML = `
            <div class="voice-recorder-inner" role="region" aria-label="Voice recording">
                <div class="voice-recorder-status" role="status" aria-live="polite">
                    <span class="voice-rec-dot"></span>
                    <span id="voice-rec-timer" role="timer" aria-live="off" aria-label="Recording duration: 0 seconds">0:00</span>
                </div>
                <div class="voice-recorder-actions">
                    <button class="btn btn-danger btn-sm" id="voice-rec-cancel-btn">Cancel</button>
                    <button class="btn btn-primary btn-sm" id="voice-rec-send-btn" disabled>Send</button>
                </div>
            </div>
        `;
        document.getElementById('message-input-container')?.appendChild(recorder);

        recorder.querySelector('#voice-rec-cancel-btn').addEventListener('click', async () => {
            await _stopVoiceRecording(true);
        });
        recorder.querySelector('#voice-rec-send-btn').addEventListener('click', async () => {
            await _stopVoiceRecording(false);
            _sendVoiceRecording().catch(err => console.warn('Voice send failed:', err));
        });
    }

    recorder.classList.remove('hidden');
    document.getElementById('message-input-container')?.classList.add('voice-recorder-open');
    // The voice-message button that opens this panel lives in the
    // composer, far from the recorder in DOM order. Land focus on
    // Cancel so keyboard users can act on (or dismiss) the panel
    // without a long Tab tour back through the composer.
    recorder.querySelector('#voice-rec-cancel-btn')?.focus?.();
    _voiceStartTime = Date.now();
    _voiceChunks = [];

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        _voiceMediaRecorder = new MediaRecorder(stream);

        _voiceMediaRecorder.ondataavailable = (e) => {
            if (e.data.size > 0) _voiceChunks.push(e.data);
        };

        _voiceMediaRecorder.onstop = () => {
            stream.getTracks().forEach(t => t.stop());
        };

        _voiceMediaRecorder.start();

        const timerEl = recorder.querySelector('#voice-rec-timer');
        const sendBtn = recorder.querySelector('#voice-rec-send-btn');
        sendBtn.disabled = false;
        let lastAnnouncedMinute = -1;
        // The panel is a single reused node: without this, a second take
        // opened showing the previous take's elapsed time until the first
        // interval tick, while its accessible name already said 0 seconds.
        timerEl.textContent = '0:00';
        timerEl.setAttribute('aria-label', 'Recording duration: 0 seconds');
        _voiceTimerInterval = setInterval(() => {
            const elapsed = Math.floor((Date.now() - _voiceStartTime) / 1000);
            const min = Math.floor(elapsed / 60);
            const sec = elapsed % 60;
            timerEl.textContent = `${min}:${sec.toString().padStart(2, '0')}`;
            // Expose a spoken, human-readable duration, but only at a
            // meaningful transition (a minute boundary). Re labelling on
            // every one-second tick would churn the accessible name.
            if (min !== lastAnnouncedMinute) {
                lastAnnouncedMinute = min;
                const minLabel = min === 1 ? 'minute' : 'minutes';
                timerEl.setAttribute(
                    'aria-label',
                    `Recording duration: ${min} ${minLabel}`,
                );
            }
        }, 1000);

    } catch {
        if (typeof showToast === 'function') window.showToast('Microphone access denied', 'error');
        _hideRecorderPanel();
        _voiceStartTime = null;
    }
}

export function _stopVoiceRecording(cancel = false) {
    if (_voiceTimerInterval) clearInterval(_voiceTimerInterval);
    _voiceTimerInterval = null;

    _hideRecorderPanel();

    if (cancel) {
        _voiceChunks = [];
    }

    return new Promise(resolve => {
        if (_voiceMediaRecorder && _voiceMediaRecorder.state !== 'inactive') {
            const recorder = _voiceMediaRecorder;
            recorder.onstop = () => {
                recorder.stream.getTracks().forEach(t => t.stop());
                resolve();
            };
            recorder.stop();
        } else {
            resolve();
        }
    });
}

export async function _sendVoiceRecording() {
    if (!_voiceChunks || _voiceChunks.length === 0) return;

    const blob = new Blob(_voiceChunks, { type: 'audio/webm' });
    const durationMs = _voiceStartTime ? Date.now() - _voiceStartTime : 0;

    const conversationId = AppState?.currentChannel?.id;
    if (!conversationId) {
        if (typeof showToast === 'function') window.showToast('No channel selected', 'error');
        return;
    }

    const MAX_AUDIO_BYTES = 3.75 * 1024 * 1024;
    if (blob.size > MAX_AUDIO_BYTES) {
        if (typeof showToast === 'function') window.showToast('Voice message too long (max ~2 minutes). Please re-record.', 'error');
        return;
    }

    try {
        // Upload the recording as multipart. The server's storage-URL screen
        // rejects ``data:`` URLs outright (SSRF/XSS hardening), so the old
        // base64 data-URL payload was always refused with 400 and the voice
        // message never sent. The multipart endpoint stores the blob and
        // returns a real URL instead.
        const result = await PlexiAPI.uploadVoiceMessage(
            conversationId,
            durationMs,
            blob
        );
        if (result.error) {
            if (typeof showToast === 'function') window.showToast('Failed to send voice message: ' + result.error.message, 'error');
        } else {
            if (typeof showToast === 'function') window.showToast('Voice message sent!', 'success');
        }
    } catch {
        if (typeof showToast === 'function') window.showToast('Failed to send voice message', 'error');
    } finally {
        _voiceChunks = [];
    }
}