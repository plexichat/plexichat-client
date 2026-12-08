// Regression: the Compact mode switch on the settings page flipped instantly
// (it is a native checkbox) but the layout class and the localStorage mirror
// were only written after the debounced cloud write settled. For at least the
// 1s debounce - and indefinitely while an offline request hung - the switch
// claimed a density the page did not have, and the failure path was the only
// code that ever touched the class. Theme, accent, font size and layout already
// preview optimistically, so compact mode must apply locally first and revert
// only when the server refuses the value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
win.AppState = { currentUser: null };
globalThis.AppState = win.AppState;

const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });

// A refused value: code 400 is a real server refusal, which the canonical
// writer reports as { ok: false } so the caller reverts the optimistic change.
let setCalls = 0;
win.PlexiAPI = {
    setSetting: async (key, value) => {
        setCalls += 1;
        assert.equal(key, 'compact_mode');
        assert.equal(value, 'true');
        return { error: { code: 400, message: 'invalid compact mode' } };
    },
};

document.body.innerHTML = `
  <input type="checkbox" role="switch" id="compact-mode">
`;

const { setupTheme } = await import('../../src/js/settings/appearance/index.js');
setupTheme();

test('compact mode applies immediately and reverts only on a refused write', async () => {
    const input = document.getElementById('compact-mode');
    toasts.length = 0;

    input.checked = true;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));

    // Synchronously, before the debounce can fire: the switch, the layout and
    // the local mirror must already agree.
    assert.equal(
        document.body.classList.contains('compact-mode'),
        true,
        'the layout must follow the switch immediately, not after the cloud write',
    );
    assert.equal(
        win.localStorage.getItem('plexichat-compact'),
        'true',
        'the local mirror must be written immediately',
    );

    // Let the canonical 1s debounce fire and the refused write settle.
    await new Promise((resolve) => setTimeout(resolve, 1500));

    assert.ok(setCalls >= 1, 'the chosen value must actually be sent to the cloud');
    assert.equal(input.checked, false, 'a refused value must turn the switch back off');
    assert.equal(
        document.body.classList.contains('compact-mode'),
        false,
        'a refused value must revert the layout',
    );
    assert.equal(
        win.localStorage.getItem('plexichat-compact'),
        'false',
        'a refused value must revert the local mirror',
    );
    assert.ok(
        toasts.some((t) => t.type === 'error' && /Failed to update compact mode/.test(t.message)),
        'a refused value must be reported as a failure: ' + JSON.stringify(toasts),
    );
    assert.ok(
        !toasts.some((t) => t.type === 'success' && /Compact mode/.test(t.message)),
        'no success toast may be shown for a value the server refused',
    );
});
