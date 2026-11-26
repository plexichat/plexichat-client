import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

// Regression: voice/ui.js defined `_hideParticipantContextMenu` twice. The
// second (winning) definition dropped the `keydown` cleanup that the first one
// performed, so every participant context-menu open attached a document
// `keydown` listener that was never removed. Repeated right-clicks (or a script
// driving them through the gateway-driven participant strip) accumulated
// listeners on `document` for the lifetime of the tab — an unbounded resource
// leak and a growing pool of stale handlers all firing on the next Escape.
//
// This test counts keydown listeners across open/close cycles and fails unless
// every listener added on open is removed on hide.

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    window.getAvatarColor = () => '#5865f2';
    window.AppState = { currentUser: { id: '7', username: 'You' }, ws: null };
    window.eval(voiceSource());
    return { vm: window.VoiceManager, window };
}

function menuEvent() {
    return { preventDefault() {}, clientX: 10, clientY: 20 };
}

test('closing the participant context menu removes its keydown listener', () => {
    const { vm, window } = bootVoice();
    const doc = window.document;

    let keydownAdded = 0;
    let keydownRemoved = 0;
    const origAdd = doc.addEventListener.bind(doc);
    const origRemove = doc.removeEventListener.bind(doc);
    doc.addEventListener = function (type, fn, opts) {
        if (type === 'keydown') keydownAdded += 1;
        return origAdd(type, fn, opts);
    };
    doc.removeEventListener = function (type, fn, opts) {
        if (type === 'keydown') keydownRemoved += 1;
        return origRemove(type, fn, opts);
    };

    const cycles = 6;
    for (let i = 0; i < cycles; i += 1) {
        vm._showParticipantContextMenu(menuEvent(), `peer-${i}`);
        vm._hideParticipantContextMenu();
    }

    assert.equal(keydownAdded, cycles, 'each open attaches one keydown listener');
    assert.equal(
        keydownRemoved,
        cycles,
        'each close must detach the keydown listener it added; no accumulation',
    );
    assert.equal(
        vm._contextMenuKeyHandler,
        null,
        'the hide handler must clear the stored keydown handler reference',
    );
    assert.equal(doc.getElementById('voice-context-menu'), null, 'menu element is removed');
});

test('an Escape keydown after close cannot reach a stale menu handler', () => {
    const { vm, window } = bootVoice();

    vm._showParticipantContextMenu(menuEvent(), 'peer-1');
    vm._hideParticipantContextMenu();

    // With the leak, this still invokes a stale handler (and clears an already
    // null reference). With the fix there is no handler left to fire.
    let threw = false;
    try {
        window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
    } catch {
        threw = true;
    }
    assert.equal(threw, false, 'a stale keydown handler must not throw after close');
    assert.equal(vm._contextMenuKeyHandler, null);
});
