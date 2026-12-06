// Regression: the PlexiScript Quick Open palette exposed role=combobox /
// role=listbox / role=option / aria-selected / aria-controls, but the focused
// input never set aria-autocomplete or aria-activedescendant, and the options
// had no stable ids to point at. Screen-reader users therefore had no way to
// know which file the arrow keys had highlighted. This pins the active-option
// half of the combobox/listbox contract on the recency-aware Quick Open surface.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');

function loadPalette(files) {
    const window = new Window({ url: 'https://plexichat.example' });
    globalThis.window = window;
    globalThis.document = window.document;
    const ctx = {
        MODAL_ID: 'plexiscript-modal',
        state: { files, recentFiles: [] },
        $: (id) => document.getElementById(id),
        switchActiveFile: () => {},
    };
    return createQuickOpenPalette(ctx);
}

const files = [
    { id: 'a', name: 'alpha.js' },
    { id: 'b', name: 'beta.js' },
    { id: 'c', name: 'gamma.js' },
];

test('the highlighted option has a stable id tracked by aria-activedescendant', () => {
    const palette = loadPalette(files);
    palette.open();

    const input = document.querySelector('.plexiscript-quick-open-input');
    const options = [...document.querySelectorAll('.plexiscript-quick-open-row')];
    assert.equal(options.length, 3, 'all files are rendered as options');
    for (const option of options) {
        assert.ok(option.id, 'every option has a stable id');
        assert.ok(['true', 'false'].includes(option.getAttribute('aria-selected')),
            'each row reports an explicit aria-selected state');
    }
    assert.equal(options[0].getAttribute('aria-selected'), 'true', 'the highlighted row reports true');

    assert.equal(input.getAttribute('aria-activedescendant'), options[0].id,
        'aria-activedescendant starts on the highlighted row');

    palette.setActive(1);
    assert.equal(input.getAttribute('aria-activedescendant'), options[1].id,
        'aria-activedescendant follows the arrow-key highlight');
    assert.equal(options[0].getAttribute('aria-selected'), 'false');
    assert.equal(options[1].getAttribute('aria-selected'), 'true');

    palette.setActive(2);
    assert.equal(input.getAttribute('aria-activedescendant'), options[2].id,
        'aria-activedescendant keeps tracking on repeated moves');

    palette.close();
});

test('an empty result list clears the active descendant', () => {
    const palette = loadPalette(files);
    palette.open();

    const input = document.querySelector('.plexiscript-quick-open-input');
    assert.ok(input.getAttribute('aria-activedescendant'), 'a result is active before filtering');

    palette.render('no-such-file');
    assert.equal(input.hasAttribute('aria-activedescendant'), false,
        'no stale option is announced when nothing matches');

    palette.close();
});
