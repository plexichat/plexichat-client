// Usability regression: free-text filtering in the UI command palette is
// debounced, but keyboard navigation and activation are synchronous. Pressing
// ArrowDown or Enter inside the debounce window used to act on the previous
// (stale) result list: the active option could jump to a command that no
// longer matches the typed query, and Enter could run it.
//
// Assertions stay scalar/boolean (option counts, text, ids) on purpose: no
// happy-dom DOM deep-diff.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createCommandPalette } = await import('../../src/js/ui/command-palette.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');

function resetDom() {
    while (closeActiveDialog(null)) { /* drain */ }
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

afterEach(resetDom);

const COMMANDS = [
    { id: 'save', label: 'Save Document', group: 'File' },
    { id: 'settings', label: 'Open Settings', group: 'Tools' },
];

function type(palette, value) {
    palette.search.value = value;
    palette.search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function key(palette, keyName) {
    palette.search.dispatchEvent(new window.KeyboardEvent('keydown', { key: keyName, bubbles: true }));
}

test('ArrowDown applies a pending typed query before moving the active option', () => {
    const palette = createCommandPalette({ commands: COMMANDS }).open();
    type(palette, 'settings');

    // Debounced: the typed query has not been applied to the list yet.
    assert.equal(palette.list.querySelectorAll('.pcx-command-option').length, 2);

    key(palette, 'ArrowDown');

    const options = palette.list.querySelectorAll('.pcx-command-option');
    assert.equal(options.length, 1, 'navigation must see the filtered list, not the stale one');
    assert.match(options[0].textContent, /Open Settings/);
    assert.equal(options[0].getAttribute('aria-selected'), 'true');
    palette.close();
});

test('Enter applies a pending typed query before running the active command', async () => {
    const palette = createCommandPalette({ commands: COMMANDS }).open();
    type(palette, 'settings');

    key(palette, 'Enter');

    const chosen = await palette.result;
    assert.equal(chosen.id, 'settings', 'Enter must run the command matching the typed query');
});
