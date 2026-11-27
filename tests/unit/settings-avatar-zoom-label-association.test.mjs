/**
 * A11y regression (WCAG 1.3.1 / 4.1.2): the avatar preview modal in
 * src/js/settings/profile/index.js rendered a visible <label>Zoom</label>
 * beside its zoom range input but never associated them (no for/id, no
 * wrapping). The visible label now names the control via for/id while the
 * existing aria-label hint is preserved.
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

function around(marker, after = 180) {
    const i = SRC.indexOf(marker);
    assert.notEqual(i, -1, `expected marker in source: ${marker}`);
    return SRC.slice(i, i + marker.length + after);
}

test('avatar zoom range input has an associated visible label', () => {
    assert.ok(
        SRC.includes('<label for="avatar-zoom">Zoom</label>'),
        'visible Zoom label must be associated with its input via for/id',
    );
    const w = around('<input type="range" id="avatar-zoom"');
    assert.match(w, /type="range"/, 'control remains a range input');
    assert.match(w, /aria-label="Avatar zoom"/, 'existing aria-label hint is preserved');
    assert.match(w, /min="1"/, 'range bounds are preserved');
});

test('label for value resolves to exactly one control id', () => {
    const labels = (SRC.match(/<label for="avatar-zoom"/g) || []).length;
    const controls = (SRC.match(/\bid="avatar-zoom"/g) || []).length;
    assert.equal(labels, 1, 'exactly one associated label');
    assert.equal(controls, 1, 'exactly one control id');
});
