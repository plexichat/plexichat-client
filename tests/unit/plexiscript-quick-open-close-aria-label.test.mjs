// Scalar/attribute-only regression: the PlexiScript Quick Open palette renders
// an icon-only × close button with no accessible name. Assistive tech previously
// announced a bare "button". No DOM construction, no happy-dom, no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscript/quick-open-palette.js', import.meta.url), 'utf8');
const GLYPH = "closeBtn.textContent = '\\u00d7';";
const LABEL = "closeBtn.setAttribute('aria-label', 'Close quick open');";

test('Quick Open close stays icon-only (bare glyph preserved)', () => {
    assert.ok(SRC.includes(GLYPH), 'bare × glyph is still rendered');
});

test('Quick Open close has a concrete accessible name', () => {
    assert.ok(SRC.includes(LABEL), 'close button exposes aria-label "Close quick open"');
    assert.ok(SRC.indexOf(LABEL) < SRC.indexOf(GLYPH), 'aria-label set on the close render path');
    assert.equal(SRC.split(LABEL).length - 1, 1, 'exactly one labelled close button');
});
