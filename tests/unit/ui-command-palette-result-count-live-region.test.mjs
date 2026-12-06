// The dialog-backed UI command palette announced "no matches" through a live
// status region but stayed silent about how many commands a typed query matched.
// The suite palette and Quick Open both expose their result count as a polite
// live region; a screen-reader user filtering this palette had no way to know
// that narrowing "save" left one command instead of the full list.
//
// Scalar attribute/text assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createCommandPalette } = await import('../../src/js/ui/command-palette.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');

function afterEach() {
    while (closeActiveDialog(null)) { /* drain dialogs */ }
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

function commands() {
    return [
        { id: 'save', label: 'Save Document', group: 'File', keywords: ['write'] },
        { id: 'save-as', label: 'Save As', group: 'File', keywords: ['write'] },
        { id: 'settings', label: 'Open Settings', group: 'Tools', keywords: ['preferences'] },
    ];
}

test('the result count is a persistent polite live status region', () => {
    afterEach();
    const palette = createCommandPalette({ commands: commands() }).open();
    const count = palette.element.querySelector('.pcx-command-count');
    assert.ok(count, 'result-count live region exists');
    assert.equal(count.getAttribute('role'), 'status', 'count is a status region');
    assert.equal(count.getAttribute('aria-live'), 'polite', 'count is announced politely');
    assert.equal(count.getAttribute('aria-atomic'), 'true', 'count is read as a whole');
    assert.equal(
        palette.element.querySelector('.pcx-command-count') === count, true,
        'one live region, not a node rebuilt on every render',
    );
    palette.close();
    afterEach();
});

test('typed queries update the announced count and dedupe unchanged text', () => {
    afterEach();
    const palette = createCommandPalette({ commands: commands() }).open();
    const count = palette.element.querySelector('.pcx-command-count');

    assert.equal(String(count.textContent), '3 commands', 'opening announces the full list');

    palette.setQuery('save');
    assert.equal(String(count.textContent), '2 commands', 'filtering announces the new count');

    // Re-running the same query must not rewrite the live region (which would
    // make assistive tech re-announce an unchanged count).
    const before = count.textContent;
    palette.setQuery('save');
    assert.equal(count.textContent, before, 'an unchanged count is not re-announced');

    palette.setQuery('settings');
    assert.equal(String(count.textContent), '1 command', 'singular count is announced');

    // Zero results are announced by the dedicated empty-state status instead,
    // so the count region stays quiet to avoid a double announcement.
    palette.setQuery('zzz-no-such-command');
    assert.equal(String(count.textContent), '', 'no duplicate no-results announcement');

    palette.close();
    afterEach();
});
