// A no-match command query must announce its "no results" message through a
// live region, not merely paint text into the listbox. Scalar attribute
// assertions only; no happy-dom DOM deep-diff.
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
        { id: 'settings', label: 'Open Settings', group: 'Tools', keywords: ['preferences'] },
    ];
}

test('no-match empty state is an announced live status region', () => {
    afterEach();
    const palette = createCommandPalette({ commands: commands() }).open();
    palette.setQuery('zzz-no-such-command');
    const empty = palette.list.querySelector('.empty-state');
    assert.ok(empty, 'empty state element rendered');
    assert.equal(empty.getAttribute('role'), 'status', 'empty state must be a status region');
    assert.equal(empty.getAttribute('aria-live'), 'polite', 'empty state must be announced politely');
    assert.equal(empty.getAttribute('aria-atomic'), 'true', 'empty message must be read as a whole');
    assert.equal(String(empty.textContent).includes('No matching commands'), true, 'message text present');
    palette.close();
    afterEach();
});

test('a matching query removes the live empty state', () => {
    afterEach();
    const palette = createCommandPalette({ commands: commands() }).open();
    palette.setQuery('zzz-no-such-command');
    assert.ok(palette.list.querySelector('.empty-state'), 'empty state shown for no matches');
    palette.setQuery('save');
    assert.equal(palette.list.querySelector('.empty-state'), null, 'no empty state once matches exist');
    assert.equal(palette.list.querySelectorAll('.pcx-command-option').length, 1, 'matching option renders');
    palette.close();
    afterEach();
});
