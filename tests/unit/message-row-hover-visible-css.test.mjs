/**
 * In the default (Next) layout, a hovered message row must use the dedicated
 * hover-surface token. It previously used `--surface-hover`, a 4.5% white/black
 * overlay that barely shifts luminance over the near-black theme background
 * (--bg-primary 11% on dark, 6% on midnight/abyss), so the hovered row blended
 * into the page. `--bg-hover` is the semantic hover token used by every other
 * interactive row and is tuned per theme (24% dark / 16% midnight / 86% light),
 * making the hover legible without any new magic colour literal.
 *
 * Scalar CSS-contract check: read the stylesheet as text and assert the
 * declaration exists. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'themes/next.css'),
    'utf8',
);

/** Return the declaration body of the exact `body.theme-next .message:hover { ... }` rule. */
function nextMessageHoverRule(source) {
    const match = /(^|\})\s*body\.theme-next\s+\.message:hover\s*\{([\s\S]*?)\}/m.exec(source);
    assert.ok(match, 'expected an exact `body.theme-next .message:hover { ... }` rule in next.css');
    return match[2];
}

test('Next-layout message hover uses the dedicated hover-surface token', () => {
    const rule = nextMessageHoverRule(CSS);
    assert.match(
        rule,
        /background:\s*var\(--bg-hover\)\s*;/,
        'message hover must declare `background: var(--bg-hover)` so the row does not blend into the page',
    );
});

test('Next-layout message hover background is token-backed, not a hard-coded colour literal', () => {
    const rule = nextMessageHoverRule(CSS);
    assert.doesNotMatch(
        rule,
        /background[^;]*#(?:[0-9a-f]{3,8})\b|background[^;]*oklch\(|background[^;]*rgb\(/i,
        'message hover background must not use a hard-coded colour literal',
    );
});
