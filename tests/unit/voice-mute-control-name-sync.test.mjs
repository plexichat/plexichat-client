// WCAG 4.1.2 regression: the user-panel mic/deafen controls carry static
// aria-label in app.html while refreshVoiceUI() rewrote only title, glyph and
// aria-pressed. aria-label wins over title for the accessible name, so a
// muted mic still announced "Mute microphone" even though the next click
// unmuted it. refreshVoiceUI() is the one helper on the click,
// voice-state-changed and init paths, so syncing aria-label there fixes every
// transition. Scalar/attribute assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;

const vm = {
    isMuted: false,
    isDeafened: false,
    _pttMode: false,
    toggleMute() { this.isMuted = !this.isMuted; },
    toggleDeafen() { this.isDeafened = !this.isDeafened; },
};
win.VoiceManager = vm;

document.body.innerHTML = `
    <button id="mic-btn" title="Mute microphone" aria-label="Mute microphone" aria-pressed="false">
        <i class="ph ph-microphone"></i>
    </button>
    <button id="deafen-btn" title="Deafen" aria-label="Deafen" aria-pressed="false">
        <i class="ph ph-headphones"></i>
    </button>
`;

const { wireVoiceControls } = await import('../../src/js/features/voice/controls.js');
wireVoiceControls();

const mic = document.getElementById('mic-btn');
const deafen = document.getElementById('deafen-btn');
const click = (el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
const pushState = () => win.dispatchEvent(new win.CustomEvent('voice-state-changed'));
function reset() {
    vm.isMuted = false;
    vm.isDeafened = false;
    vm._pttMode = false;
    pushState();
}

test('initial sync: accessible name matches title and unpressed state', () => {
    reset();
    assert.equal(mic.getAttribute('aria-label'), 'Mute microphone');
    assert.equal(mic.title, 'Mute microphone');
    assert.equal(mic.getAttribute('aria-pressed'), 'false');
    assert.equal(mic.querySelector('i').className, 'ph ph-microphone');
    assert.equal(deafen.getAttribute('aria-label'), 'Deafen');
    assert.equal(deafen.title, 'Deafen');
    assert.equal(deafen.getAttribute('aria-pressed'), 'false');
    assert.equal(deafen.querySelector('i').className, 'ph ph-headphones');
});

test('click path: aria-label flips together with title, glyph and aria-pressed', () => {
    reset();
    click(mic);
    assert.equal(mic.getAttribute('aria-label'), 'Unmute microphone', 'muted mic announces Unmute');
    assert.equal(mic.title, 'Unmute microphone');
    assert.equal(mic.getAttribute('aria-pressed'), 'true');
    assert.equal(mic.querySelector('i').className, 'ph ph-microphone-slash');
    click(mic);
    assert.equal(mic.getAttribute('aria-label'), 'Mute microphone', 'unmuted mic announces Mute');
    assert.equal(mic.getAttribute('aria-pressed'), 'false');
    assert.equal(mic.querySelector('i').className, 'ph ph-microphone');

    click(deafen);
    assert.equal(deafen.getAttribute('aria-label'), 'Undeafen', 'deafened control announces Undeafen');
    assert.equal(deafen.title, 'Undeafen');
    assert.equal(deafen.getAttribute('aria-pressed'), 'true');
    assert.equal(deafen.querySelector('i').className, 'ph ph-ear-slash');
    click(deafen);
    assert.equal(deafen.getAttribute('aria-label'), 'Deafen', 'undeafened control announces Deafen');
    assert.equal(deafen.getAttribute('aria-pressed'), 'false');
    assert.equal(deafen.querySelector('i').className, 'ph ph-headphones');
});

test('external state event: pushed PTT/deafen changes refresh the same name', () => {
    reset();
    vm._pttMode = true;
    pushState();
    assert.equal(mic.getAttribute('aria-label'), 'Hold V to speak (PTT)');
    assert.equal(mic.title, 'Hold V to speak (PTT)');
    assert.equal(mic.getAttribute('aria-pressed'), 'true');
    vm._pttMode = false;
    vm.isDeafened = true;
    pushState();
    assert.equal(mic.getAttribute('aria-label'), 'Mute microphone');
    assert.equal(deafen.getAttribute('aria-label'), 'Undeafen');
    assert.equal(deafen.getAttribute('aria-pressed'), 'true');
    vm.isDeafened = false;
    pushState();
    assert.equal(deafen.getAttribute('aria-label'), 'Deafen');
    assert.equal(deafen.getAttribute('aria-pressed'), 'false');
});
