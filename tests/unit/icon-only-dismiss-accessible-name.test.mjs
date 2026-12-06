// A11y regression: several modal dismiss controls are icon-only (`&times;` or
// a bare `<i class="ph ph-x">`) with no visible text. Without an accessible
// name, assistive tech announces a bare "button" with no way to tell it closes
// the dialog. The repo's `lint:aria` only scans inline `icon-btn` JS, so these
// template-string controls were never covered.
//
// Assertions are scalar/boolean source checks only -- no DOM construction or
// deep-diffing. They must fail on the unfixed source.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function read(rel) {
    return fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

/** Each case pins the exact icon-only button (before/after) by source text. */
const CASES = [
    {
        file: 'src/js/friends/context-menu.js',
        label: 'Close report user dialog',
        before: '<button class="close-btn" data-close>&times;</button>',
    },
    {
        file: 'src/js/join.js',
        label: 'Close remote user profile',
        before: '<button class="modal-close">&times;</button>',
    },
    {
        file: 'src/js/join.js',
        label: 'Close Join connections',
        before: '<button class="modal-close" type="button">&times;</button>',
    },
    {
        file: 'src/js/modules/servers/parts/server-settings-data.js',
        label: 'Close webhook secret dialog',
        before: '<button class="close-btn" data-close>&times;</button>',
    },
    {
        file: 'src/js/voice/media.js',
        label: 'Close voice chat setup dialog',
        before: '<button class="close-btn" data-close><i class="ph ph-x"></i></button>',
    },
    {
        file: 'src/js/whiteboard/lifecycle.js',
        label: 'Close whiteboard',
        before: '\'<button id="\' + MODAL_ID + \'-close" style=',
    },
];

for (const { file, label, before } of CASES) {
    test(`${file}: icon-only dismiss button is named "${label}"`, () => {
        const src = read(file);
        assert.ok(src.includes(`aria-label="${label}"`), 'button carries an aria-label');
        assert.ok(src.includes(`title="${label}"`), 'title mirrors the label for mouse users');
        assert.ok(!src.includes(before), 'original unlabeled button is gone');
    });
}

test('named dismiss buttons stay icon-only (no visible text added)', () => {
    // The glyph/icon is preserved: only attributes were added.
    const contextMenu = read('src/js/friends/context-menu.js');
    assert.match(
        contextMenu,
        /<button class="close-btn" data-close[^>]*aria-label="Close report user dialog"[^>]*>&times;<\/button>/,
    );
    const voice = read('src/js/voice/media.js');
    assert.match(
        voice,
        /<button class="close-btn" data-close[^>]*aria-label="Close voice chat setup dialog"[^>]*><i class="ph ph-x"><\/i><\/button>/,
    );
});
