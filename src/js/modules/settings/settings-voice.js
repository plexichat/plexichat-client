/**
 * Settings Voice Module
 * Voice input/output selection and noise suppression toggles.
 * Extracted from settings.js (voice-related settings stubs).
 */
import { readStorage, writeStorage } from '../../storage.js';
import { escapeAttribute, escapeHtml } from '../../ui/sanitize.js';

function setupVoiceSettings() {
    // Input device selection
    const micSelect = document.getElementById('voice-input-device');
    if (micSelect && navigator.mediaDevices?.enumerateDevices) {
        navigator.mediaDevices.enumerateDevices().then(devices => {
            const audioInputs = devices.filter(d => d.kind === 'audioinput');
            micSelect.innerHTML = audioInputs.map(d =>
                `<option value="${escapeAttribute(d.deviceId)}">${escapeHtml(d.label || 'Microphone ' + (audioInputs.indexOf(d) + 1))}</option>`
            ).join('');
            const savedMic = readStorage('plexichat-voice-mic');
            if (savedMic && audioInputs.some(d => d.deviceId === savedMic)) {
                micSelect.value = savedMic;
            }
        }).catch(() => {});
    }

    // Output device selection
    const speakerSelect = document.getElementById('voice-output-device');
    if (speakerSelect && navigator.mediaDevices?.enumerateDevices) {
        navigator.mediaDevices.enumerateDevices().then(devices => {
            const audioOutputs = devices.filter(d => d.kind === 'audiooutput');
            speakerSelect.innerHTML = audioOutputs.map(d =>
                `<option value="${escapeAttribute(d.deviceId)}">${escapeHtml(d.label || 'Speaker ' + (audioOutputs.indexOf(d) + 1))}</option>`
            ).join('');
            const savedSpeaker = readStorage('plexichat-voice-speaker');
            if (savedSpeaker && audioOutputs.some(d => d.deviceId === savedSpeaker)) {
                speakerSelect.value = savedSpeaker;
            }
        }).catch(() => {});
    }

    // Save input selection
    micSelect?.addEventListener('change', (e) => {
        writeStorage('plexichat-voice-mic', e.target.value);
        if (typeof VoiceManager !== 'undefined') VoiceManager.updateInputDevice?.(e.target.value);
    });

    // Save output selection
    speakerSelect?.addEventListener('change', (e) => {
        writeStorage('plexichat-voice-speaker', e.target.value);
        if (typeof VoiceManager !== 'undefined') VoiceManager.setOutputDevice?.(e.target.value);
    });

    // Noise suppression toggle
    const noiseSuppressionToggle = document.getElementById('voice-noise-suppression');
    noiseSuppressionToggle?.addEventListener('change', (e) => {
        writeStorage('plexichat-noise-suppression', e.target.checked);
        if (typeof VoiceManager !== 'undefined') VoiceManager.setNoiseSuppression?.(e.target.checked);
    });
    const savedNoiseSuppression = readStorage('plexichat-noise-suppression') !== 'false';
    if (noiseSuppressionToggle) noiseSuppressionToggle.checked = savedNoiseSuppression;

    // Echo cancellation toggle
    const echoCancellationToggle = document.getElementById('voice-echo-cancellation');
    echoCancellationToggle?.addEventListener('change', (e) => {
        writeStorage('plexichat-echo-cancellation', e.target.checked);
        if (typeof VoiceManager !== 'undefined') VoiceManager.setEchoCancellation?.(e.target.checked);
    });
    const savedEchoCancellation = readStorage('plexichat-echo-cancellation') !== 'false';
    if (echoCancellationToggle) echoCancellationToggle.checked = savedEchoCancellation;

    const acousticDefenseToggle = document.getElementById('voice-acoustic-defense');
    acousticDefenseToggle?.addEventListener('change', (e) => {
        writeStorage('plexichat-acoustic-defense', e.target.checked);
        if (typeof VoiceManager !== 'undefined') VoiceManager.setAcousticDefenseEnabled?.(e.target.checked);
        window.showToast('Acoustic defense ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });
    const savedAcousticDefense = readStorage('plexichat-acoustic-defense') !== 'false';
    if (acousticDefenseToggle) acousticDefenseToggle.checked = savedAcousticDefense;
}

// Attach to window
window.setupVoiceSettings = setupVoiceSettings;

export { setupVoiceSettings };
