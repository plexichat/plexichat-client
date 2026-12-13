/**
 * Settings Voice Module
 * Voice input/output selection and noise suppression toggles.
 * Extracted from settings.js (voice-related settings stubs).
 */
import { readStorage, removeStorage, writeStorage } from '../../storage.js';
import { escapeAttribute, escapeHtml } from '../../ui/sanitize.js';

const DEFAULT_DEVICE_LABEL = 'Default device';

/**
 * Rebuild one device picker from the enumerated devices.
 *
 * The page ships each select with an explicit "Default device" entry, but the
 * old code replaced the whole innerHTML: after the first enumeration there was
 * no way back to the system default. A saved device id also stayed in storage
 * when its device was unplugged, while the select silently displayed the first
 * device. Voice requests the saved id with `{ exact }`, so the next join failed
 * with OverconstrainedError instead of falling back. Clear the stale id so the
 * picker and the constraints agree on what will be used.
 */
function populateDeviceSelect(select, devices, kind, storageKey) {
    if (!select) return;
    const matching = devices.filter(d => d.kind === kind);
    const fallbackLabel = kind === 'audioinput' ? 'Microphone' : 'Speaker';
    select.innerHTML =
        `<option value="">${DEFAULT_DEVICE_LABEL}</option>` +
        matching.map((d, index) =>
            `<option value="${escapeAttribute(d.deviceId)}">${escapeHtml(d.label || `${fallbackLabel} ${index + 1}`)}</option>`
        ).join('');

    const saved = readStorage(storageKey, '');
    if (saved && matching.some(d => d.deviceId === saved)) {
        select.value = saved;
    } else {
        if (saved) removeStorage(storageKey);
        select.value = '';
    }
}

function setupVoiceSettings() {
    const micSelect = document.getElementById('voice-input-device');
    const speakerSelect = document.getElementById('voice-output-device');

    // One enumeration feeds both pickers: two parallel calls could disagree
    // about the device list when a headset is plugged in between them.
    if ((micSelect || speakerSelect) && navigator.mediaDevices?.enumerateDevices) {
        navigator.mediaDevices.enumerateDevices().then(devices => {
            populateDeviceSelect(micSelect, devices, 'audioinput', 'plexichat-voice-mic');
            populateDeviceSelect(speakerSelect, devices, 'audiooutput', 'plexichat-voice-speaker');
        }).catch(() => {
            // Enumeration can be refused (insecure context, blocked media
            // access). Both selects keep the "Default device" entry from the
            // page markup, so voice still uses the system default.
        });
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
    // Acoustic defense is opt-in: an unsaved preference means off, the
    // same reading the voice constraint builder uses with its 'false'
    // fallback. `!== 'false'` with no fallback seeded the toggle on for
    // a never-saved preference (missing key reads null) while fresh
    // sessions captured with it off.
    const savedAcousticDefense = readStorage('plexichat-acoustic-defense', 'false') === 'true';
    if (acousticDefenseToggle) acousticDefenseToggle.checked = savedAcousticDefense;
}

// Attach to window
window.setupVoiceSettings = setupVoiceSettings;

export { setupVoiceSettings };
