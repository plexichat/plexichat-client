/**
 * Hover tints are semi-transparent overlays throughout the client
 * (src/css/README.md, rule 4), and the e2e suite asserts that a hovered message
 * row resolves to an rgba() with alpha below 0.5.
 *
 * The Next layout used to re-declare `body.theme-next .message:hover` with the
 * opaque `--bg-hover`, painting a solid block over the row instead of the
 * translucent overlay messages.css already applies. The override is gone: the
 * row now takes the shared `--surface-hover` tint, which the theme also uses
 * for its other interactive surfaces.
 *
 * Scalar CSS-contract checks: read the stylesheets as text. No DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), rel),
    'utf8',
);
const NEXT = read('themes/next.css');
const BASE = read('features/messages.css');

test('Next layout does not override the shared message hover tint', () => {
    assert.equal(
        /(^|\})\s*body\.theme-next\s+\.message:hover\s*\{/.test(NEXT),
        false,
        'next.css must not re-declare the author-row hover surface',
    );
});

test('the shared message hover tint is the translucent surface token', () => {
    const rule = /\.message:hover\s*\{([^}]*)\}/.exec(BASE);
    assert.ok(rule, 'messages.css must declare the shared .message:hover tint');
    assert.match(rule[1], /background:\s*var\(--surface-hover\)\s*;/,
        'the hovered row takes the translucent overlay token');
    assert.doesNotMatch(rule[1], /background[^;]*var\(--bg-hover\)/,
        'the opaque state fill must not be used as a hover overlay');
});
