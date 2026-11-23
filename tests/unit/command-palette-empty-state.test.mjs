// Usability regression: a command query with no matches must not leave the
// palette's result list blank with no explanation. An empty result set has to
// render an explanatory empty-state message so the user can tell "no matches"
// from "still loading / broken".
//
// Assertions stay scalar/boolean (text, option counts) on purpose: this suite
// must never deep-diff happy-dom DOM graphs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createCommandPalette } = await import('../../src/js/ui/command-palette.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');

const EMPTY_TEXT = 'No matching commands';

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

test('a no-match query shows an empty-state message instead of a blank list', () => {
    afterEach();
    const palette = createCommandPalette({ commands: commands() }).open();
    palette.setQuery('zzz-no-such-command');
    const text = String(palette.list.textContent);
    assert.equal(
        text.includes(EMPTY_TEXT),
        true,
        `no-match query must explain itself, got: ${JSON.stringify(text)}`,
    );
    assert.equal(palette.list.querySelectorAll('.pcx-command-option').length, 0, 'no phantom options');
    palette.close();
    afterEach();
});

test('the empty-state follows the current query, with no stale message', () => {
    afterEach();
    const palette = createCommandPalette({ commands: commands() }).open();

    palette.setQuery('zzz-no-such-command');
    assert.equal(String(palette.list.textContent).includes(EMPTY_TEXT), true, 'no matches -> empty state');

    // A different command set (e.g. after an account switch) must not inherit
    // the previous render's message, and a matching query must clear it.
    palette.setQuery('save');
    assert.equal(String(palette.list.textContent).includes(EMPTY_TEXT), false, 'matches -> no empty state');
    assert.equal(palette.list.querySelectorAll('.pcx-command-option').length, 1, 'matching option renders');

    palette.setQuery('zzz-no-such-command');
    assert.equal(String(palette.list.textContent).includes(EMPTY_TEXT), true, 'no matches again -> empty state');
    assert.equal(palette.list.querySelectorAll('.pcx-command-option').length, 0, 'no stale option survives');
    palette.close();
    afterEach();
});
