// Voice-call recording status is painted by _showRecordingIndicator(). The
// "Recording" label was visible-only: no role=status and no aria-live, so
// assistive tech was never told recording started. Scalar/attribute-only
// assertions -- no happy-dom DOM deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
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
    vm._setupVoiceUI();
    return { vm, window };
}

test('recording indicator is a polite status region when shown from the template', () => {
    const { vm, window } = bootVoice();
    vm._showRecordingIndicator();
    const indicator = window.document.getElementById('voice-recording-indicator');
    assert.ok(indicator, 'recording indicator was shown');
    assert.equal(indicator.getAttribute('role'), 'status');
    assert.equal(indicator.getAttribute('aria-live'), 'polite');
    assert.equal(indicator.getAttribute('aria-atomic'), 'true');
    assert.equal(indicator.classList.contains('hidden'), false);
    assert.equal((indicator.textContent || '').includes('Recording'), true);
});

test('recording indicator created on demand also carries live-region semantics', () => {
    const { vm, window } = bootVoice();
    // Simulate a panel supplied without the recording indicator node.
    window.document.getElementById('voice-recording-indicator')?.remove();
    vm._showRecordingIndicator();
    const indicator = window.document.getElementById('voice-recording-indicator');
    assert.ok(indicator, 'recording indicator was created');
    assert.equal(indicator.getAttribute('role'), 'status');
    assert.equal(indicator.getAttribute('aria-live'), 'polite');
    assert.equal(indicator.getAttribute('aria-atomic'), 'true');
    assert.equal((indicator.textContent || '').includes('Recording'), true);
    // A second paint must not change the announced attributes.
    vm._showRecordingIndicator();
    assert.equal(indicator.getAttribute('role'), 'status');
    assert.equal(indicator.getAttribute('aria-live'), 'polite');
});
