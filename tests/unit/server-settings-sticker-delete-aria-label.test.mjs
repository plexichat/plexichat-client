// A11y regression (WCAG 4.1.2 / 2.4.6): the server-settings sticker list
// renders a delete control whose only visible content is a trash icon
// (<i class="ph ph-trash">). Its sibling emoji-delete control in
// server-settings-data.js already carries an aria-label; the sticker path did
// not, so assistive tech announced a bare "button" with no action.
// Scalar/source-attribute assertions only -- no DOM construction or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url),
    'utf8',
);

const START = "const deleteBtn = document.createElement('button');";
const ANCHOR = "deleteBtn.title = 'Delete Sticker';";
const END = 'deleteBtn.onclick';

function renderWindow() {
    const i = SRC.indexOf(ANCHOR);
    assert.ok(i >= 0, 'sticker delete render path is present');
    const start = SRC.lastIndexOf(START, i);
    const end = SRC.indexOf(END, i);
    assert.ok(start >= 0 && end > i, 'sticker delete render window is intact');
    return SRC.slice(start, end);
}

test('server-settings sticker delete stays an icon-only button with intact wiring', () => {
    const win = renderWindow();
    assert.match(win, /deleteBtn\.innerHTML = '<i class="ph ph-trash"><\/i>'/,
        'the trash glyph remains the only visible content');
    assert.match(win, /deleteBtn\.className = 'delete-emoji-btn'/,
        'the button class / click wiring is unchanged');
    assert.match(win, /deleteBtn\.title = 'Delete Sticker';/,
        'the mouse-user title is preserved');
});

test('icon-only sticker delete button has an explicit aria-label accessible name', () => {
    const win = renderWindow();
    assert.match(win, /deleteBtn\.setAttribute\('aria-label',\s*'Delete sticker'\);/,
        'the icon-only delete needs a non-empty aria-label');
    assert.equal((win.match(/setAttribute\('aria-label'/g) || []).length, 1,
        'exactly one aria-label assignment in the render window');
    assert.doesNotMatch(win, /deleteBtn\.title = 'Delete Sticker';\s*deleteBtn\.onclick/,
        'the bare title-only button is gone');
});
