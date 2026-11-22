/**
 * The canonical `.tooltip` must read the same elevated surface token as every
 * other floating overlay (`.context-menu`, `.modal-content`, `.toast`, ...).
 *
 * It previously used `--bg-primary`, which is the *page* background (oklch(11%)
 * on dark / 97% on light). A tooltip sitting on that same surface had no
 * contrasting fill behind its hairline border, so it blended into the page.
 * `--bg-elevated` gives the tooltip a distinct fill (19% dark / 100% light),
 * restoring depth without introducing any new magic colour literal.
 *
 * This is a scalar CSS-contract check: read the stylesheet as text and assert
 * the declaration exists. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'components/tooltips.css'),
    'utf8',
);

/** Return the declaration body of the first exact `.tooltip { ... }` rule. */
function tooltipRule(source) {
    const match = /(^|\})\s*\.tooltip\s*\{([\s\S]*?)\}/m.exec(source);
    assert.ok(match, 'expected an exact `.tooltip { ... }` rule in tooltips.css');
    return match[2];
}

test('canonical tooltip uses the elevated surface background token', () => {
    const rule = tooltipRule(CSS);
    assert.match(
        rule,
        /background:\s*var\(--bg-elevated\)\s*;/,
        '.tooltip must declare `background: var(--bg-elevated)` so it does not share the page fill',
    );
});

test('tooltip background is token-backed, not a hard-coded colour literal', () => {
    const rule = tooltipRule(CSS);
    assert.doesNotMatch(
        rule,
        /background[^;]*#(?:[0-9a-f]{3,8})\b|background[^;]*oklch\(|background[^;]*rgb\(/i,
        '.tooltip background must not use a hard-coded colour literal',
    );
});
