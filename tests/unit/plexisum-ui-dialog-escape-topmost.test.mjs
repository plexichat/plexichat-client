/**
 * Escape arbitration between a PlexiSum dialog and the suite command palette.
 *
 * createDialog listens for Escape on document. When the suite palette is
 * opened above it, both used to react to one press: the palette closed and the
 * dialog's Escape callback ran (closing it too). Both surfaces now share the
 * suite overlay stack, so the dialog ignores Escape unless it is topmost.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/suite' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.KeyboardEvent = window.KeyboardEvent;

const { createDialog } = await import('../../src/js/suite/apps/plexisum/local-viewer/ui-dialog.js');
const { createCommandPalette } = await import('../../src/js/suite/shared/command-palette.js');

function palette() {
    const root = document.createElement('div');
    document.body.appendChild(root);
    return { root, api: createCommandPalette({ root, doc: document, commands: () => [] }) };
}

const press = (target, key) => target.dispatchEvent(
    new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
);

test('Escape in the palette above a PlexiSum dialog leaves the dialog open', () => {
    const escapes = [];
    const dialog = createDialog({ title: 'Export', doc: document, onEscape: () => escapes.push('dialog') });
    dialog.open();
    assert.equal(document.contains(dialog.overlay), true, 'dialog mounted');

    const { root, api } = palette();
    api.open();
    const input = root.querySelector('.suite-palette-input');

    press(input, 'Escape');
    assert.equal(api.isOpen(), false, 'palette closed');
    assert.deepEqual(escapes, [], 'the dialog under the palette did not also close');
    assert.equal(document.contains(dialog.overlay), true, 'dialog overlay still mounted');

    press(document.body, 'Escape');
    assert.deepEqual(escapes, ['dialog'], 'the next Escape reaches the dialog');

    dialog.close();
    api.destroy();
});

test('Escape only closes the topmost of two nested PlexiSum dialogs', () => {
    const escapes = [];
    const first = createDialog({ title: 'First', doc: document, onEscape: () => { escapes.push('first'); first.close(); } });
    const second = createDialog({ title: 'Second', doc: document, onEscape: () => { escapes.push('second'); second.close(); } });
    first.open();
    second.open();

    press(document.body, 'Escape');
    assert.deepEqual(escapes, ['second'], 'only the dialog opened last handled Escape');

    press(document.body, 'Escape');
    assert.deepEqual(escapes, ['second', 'first'], 'the remaining dialog handles the next Escape');

    first.close();
    second.close();
});
