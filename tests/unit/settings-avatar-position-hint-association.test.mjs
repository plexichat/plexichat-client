/**
 * A11y regression (WCAG 1.3.1 / 4.1.2): the avatar preview modal in
 * src/js/settings/profile/index.js rendered a visible helper paragraph
 * ("Drag the image or use arrows to position") beside its zoom range input
 * but never linked it, so screen-reader users missed the explanation.
 * The hint now carries an id and the range input references it via
 * aria-describedby.
 *
 * Scalar/source-attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/settings/profile/index.js', import.meta.url),
    'utf8',
);

test('avatar zoom input describes itself with the visible position hint', () => {
    const at = SRC.indexOf('<input type="range" id="avatar-zoom"');
    assert.notEqual(at, -1, 'zoom range input must render in the avatar modal');
    const w = SRC.slice(at, at + 260);
    assert.match(w, /aria-describedby="avatar-position-hint"/,
        'zoom input must reference the visible hint');
    assert.match(w, /aria-label="Avatar zoom"/, 'existing aria-label is preserved');
    assert.match(w, /type="range"/, 'control remains a range input');
    assert.match(w, /min="1"/, 'range bounds are preserved');
});

test('the position hint exists exactly once with one matching idref', () => {
    const hints = SRC.match(/<p class="avatar-position-hint" id="avatar-position-hint">/g) || [];
    assert.equal(hints.length, 1, 'exactly one id-bearing hint paragraph');
    const ids = (SRC.match(/id="avatar-position-hint"/g) || []).length;
    const refs = (SRC.match(/aria-describedby="avatar-position-hint"/g) || []).length;
    assert.equal(ids, 1, 'one hint id');
    assert.equal(refs, 1, 'one aria-describedby reference');
});

test('the helper text is retained in the render path', () => {
    assert.ok(SRC.includes('Drag the image or use arrows to position'),
        'visible helper text must remain in the render path');
});
