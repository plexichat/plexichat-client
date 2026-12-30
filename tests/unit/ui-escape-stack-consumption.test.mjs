// Regression: the topmost dialog owns Escape even when it refuses to close.
//
// ui/dialog.js used to return from its capture-phase Escape handler when the
// top dialog was created with closeOnEscape:false, leaving the press free to
// reach the shared modal stack underneath. The command palette is the real
// case: it manages Escape itself, so pressing Escape in a palette opened from a
// modal closed the palette AND the modal behind it. A top layer that cannot
// close must still consume the key; `onEscape` is how it opts into handling it.
//
// Plain happy-dom: scalar/boolean assertions only, no DOM deep-diffs.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createDialog, openDialog, closeActiveDialog } = await import('../../src/js/ui/dialog.js');
const { createCommandPalette } = await import('../../src/js/ui/command-palette.js');

const cleanups = [];

afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup());
    while (closeActiveDialog(null)) { /* drain the dialog stack */ }
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// Stand-in for the shared modal stack (ui/modal.js): a modal in the DOM plus a
// document-level Escape handler. It deliberately does not check `inert`, which
// is exactly how the real handler behaved when it closed the modal behind an
// open dialog.
function openLowerModal() {
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'lower-modal';
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open palette';
    modal.appendChild(opener);
    document.body.appendChild(modal);
    opener.focus();

    const state = { escapes: 0 };
    const onKeyDown = (event) => {
        if (event.key !== 'Escape') return;
        state.escapes += 1;
        modal.classList.add('hidden');
    };
    document.addEventListener('keydown', onKeyDown);
    cleanups.push(() => document.removeEventListener('keydown', onKeyDown));
    return { modal, opener, state };
}

function pressEscape(target) {
    const event = new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    });
    target.dispatchEvent(event);
    return event;
}

test('Escape in the command palette does not dismiss the modal below', async () => {
    const lower = openLowerModal();
    const palette = createCommandPalette({
        commands: [{ id: 'alpha', label: 'Alpha' }],
    }).open();

    const event = pressEscape(palette.search);

    assert.equal(palette.dialog.isOpen, false, 'the palette still closes itself');
    assert.equal(await palette.result, null);
    assert.equal(lower.state.escapes, 0, 'the modal below never sees Escape');
    assert.equal(lower.modal.classList.contains('hidden'), false, 'the modal stays open');
    assert.equal(event.defaultPrevented, true, 'the top layer consumed the key');
    assert.ok(document.activeElement === lower.opener, 'focus returns to the palette opener');
});

test('a dialog that refuses Escape still consumes it instead of closing the modal below', () => {
    const lower = openLowerModal();
    const top = openDialog({ title: 'Cannot dismiss', closeOnEscape: false });

    const event = pressEscape(top.closeButton);

    assert.equal(top.isOpen, true, 'the refusing dialog stays open');
    assert.equal(lower.state.escapes, 0, 'the modal below never sees Escape');
    assert.equal(lower.modal.classList.contains('hidden'), false, 'the modal stays open');
    assert.equal(event.defaultPrevented, true, 'the top layer consumed the key');
});

test('onEscape lets a refusing dialog handle the key itself after it is consumed', () => {
    const lower = openLowerModal();
    let received = 0;
    const top = createDialog({
        title: 'Custom Escape',
        closeOnEscape: false,
        onEscape: () => {
            received += 1;
            top.close('handled');
        },
    }).open();

    const event = pressEscape(top.closeButton);

    assert.equal(received, 1, 'the dialog received the consumed key');
    assert.equal(top.isOpen, false, 'the callback chose to close the dialog');
    assert.equal(lower.state.escapes, 0, 'the modal below never sees Escape');
    assert.equal(event.defaultPrevented, true);
});

test('a dismissible dialog closes on Escape, restores focus, and stops there', () => {
    const lower = openLowerModal();
    const top = openDialog({ title: 'Normal' });

    const event = pressEscape(top.closeButton);

    assert.equal(top.isOpen, false);
    assert.equal(lower.state.escapes, 0, 'the modal below never sees Escape');
    assert.equal(event.defaultPrevented, true);
    assert.ok(document.activeElement === lower.opener, 'focus returns to the opener');
});
