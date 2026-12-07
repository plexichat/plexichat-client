// A11y regression: the message edit indicator in src/js/messages.js renders its
// dismiss control as an icon-only <button> carrying just a bare `&times;` glyph
// (no visible text). An earlier fix labelled the sibling "Cancel reply" button
// in the reply indicator, but this edit counterpart was missed, so assistive
// tech announced a bare "button" with no way to tell it cancels editing.
//
// Assertions are scalar/boolean source checks only -- no DOM construction or
// deep-diffing. They must fail on the unfixed source.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/messages.js', import.meta.url),
    'utf8',
);

/** The icon-only dismiss button template inside the message edit indicator. */
function editCancelButton() {
    const btn = SRC.match(/<button class="cancel-edit"[^>]*>[^<]*<\/button>/);
    return btn ? btn[0] : '';
}

test('the edit indicator exposes an icon-only cancel button', () => {
    const btn = editCancelButton();
    assert.ok(btn, 'expected the icon-only cancel-edit button in the edit indicator');
    assert.match(
        btn,
        /^<button class="cancel-edit"[^>]*>&times;<\/button>$/,
        'stays icon-only: original glyph and class kept, no visible text added, no restyle',
    );
});

test('the icon-only edit cancel button has an accessible name', () => {
    const btn = editCancelButton();
    assert.ok(btn, 'expected the icon-only cancel-edit button in the edit indicator');
    const label = btn.match(/aria-label="([^"]+)"/);
    assert.ok(label, 'icon-only control must carry an accessible name via aria-label');
    assert.match(label[1], /cancel/i, 'accessible name describes cancelling');
    assert.match(label[1], /edit/i, 'accessible name identifies the edit action');
});
