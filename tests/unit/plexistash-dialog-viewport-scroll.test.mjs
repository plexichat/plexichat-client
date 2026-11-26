/**
 * PlexiStash confirm dialog — small-screen viewport guard.
 *
 * `.plexistash-dialog` is a centered alertdialog inside a fixed full-screen
 * overlay. Without a max-height + internal scroll, a long item name / detail
 * string pushes the panel past the viewport on short screens and the action
 * buttons become unreachable (the overlay has no scroll of its own).
 *
 * This reads the stylesheet directly: string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);

/** Exact top-level rule body for a simple class selector. */
function ruleBody(selector) {
    const start = CSS.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing rule ${selector}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced rule ${selector}`);
    return CSS.slice(open + 1, close);
}

const dialog = ruleBody('.plexistash-dialog');

test('PlexiStash confirm dialog is height-bounded to the viewport', () => {
    assert.match(dialog, /max-height:\s*90vh\s*;/);
});

test('PlexiStash confirm dialog scrolls internally when content overflows', () => {
    assert.match(dialog, /overflow-y:\s*auto\s*;/);
});

test('height bound reuses the existing vh convention (no new magic value)', () => {
    assert.match(dialog, /max-height:\s*90vh\s*;/);
    assert.equal(/max-height:\s*\d+px\s*;/.test(dialog), false);
});
