// A11Y regression: the voice recording-consent prompt is a real modal
// (aria-modal dialog with the page behind it inerted), but it was built by
// hand outside the shared modal stack: focus was never moved into it, so the
// focused opener stayed behind inert/aria-hidden content, Tab was not trapped,
// and dismissal never returned focus. It now opens/closes through ui/modal.js
// exactly like the voice certificate dialog. Scalar assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Event = win.Event;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.showToast = () => {};

const { createUiMethods } = await import('../../src/js/voice/ui.js');

/** The consent dialog only needs a few VoiceManager members to run. */
function makeContext() {
    const ui = createUiMethods();
    const ctx = Object.create(ui);
    Object.assign(ctx, {
        OPCODES: { VOICE_STATE_UPDATE: 4 },
        currentChannelId: 'channel-1',
        _consented: null,
        _sendVoiceMessage() {},
        leaveChannel() {},
    });
    return ctx;
}

function mountOpener() {
    document.body.innerHTML = '<button id="join-voice" type="button">Join</button>';
    const opener = document.getElementById('join-voice');
    opener.focus();
    return opener;
}

test('recording consent dialog moves focus inside itself on open', () => {
    const opener = mountOpener();
    makeContext()._showRecordingConsentModal();

    const modal = document.getElementById('recording-consent-modal');
    assert.ok(modal, 'consent dialog rendered');
    assert.equal(modal.classList.contains('hidden'), false, 'consent dialog is visible');
    assert.equal(modal.contains(document.activeElement), true,
        'focus is inside the dialog, not on the now-inert opener');
    assert.equal(document.activeElement === opener, false,
        'the opener is not left focused behind aria-hidden content');
    assert.equal(modal.getAttribute('aria-modal'), 'true', 'consent dialog is modal');
});

test('dismissing recording consent returns focus to the opener', () => {
    const opener = mountOpener();
    makeContext()._showRecordingConsentModal();

    document.getElementById('recording-consent-no').click();

    assert.equal(document.getElementById('recording-consent-modal'), null,
        'consent dialog removed after an explicit answer');
    assert.equal(document.activeElement === opener, true,
        'focus is handed back to the control that opened the dialog');
});
