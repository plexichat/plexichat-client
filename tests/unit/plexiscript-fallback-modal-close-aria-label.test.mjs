// Scalar/attribute-only regression: the PlexiScript fallback modal renders an
// icon-only × close button. It must keep the bare glyph and expose a concrete
// accessible name so assistive tech can tell what it closes.
// No happy-dom construction, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscript/lifecycle.js', import.meta.url), 'utf8');
const GLYPH = "closeBtnEl.textContent = '\\u00d7';";
const LABEL = "closeBtnEl.setAttribute('aria-label', 'Close Plexiscript modal');";

test('PlexiScript fallback modal close stays icon-only (bare glyph preserved)', () => {
    assert.ok(SRC.includes(GLYPH), 'bare × glyph is still rendered');
});

test('PlexiScript fallback modal close has a concrete accessible name', () => {
    assert.ok(SRC.includes(LABEL), 'close button exposes aria-label "Close Plexiscript modal"');
    assert.ok(SRC.indexOf(LABEL) < SRC.indexOf(GLYPH), 'aria-label set on the close button render path');
    assert.equal(SRC.split(LABEL).length - 1, 1, 'exactly one labelled close button');
});
