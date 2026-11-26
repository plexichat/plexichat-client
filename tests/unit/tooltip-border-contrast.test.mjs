/**
 * Tooltip / floating-surface contrast regression.
 *
 * The canonical `.tooltip` used a `--bg-primary` background and only a faint
 * `--shadow-base`, so on surfaces sharing that background it blended in with
 * no separating edge. Other floating surfaces (`.context-menu`, `.toast`)
 * already carry a hairline `1px solid var(--border)` edge. This test reads the
 * stylesheet as text and asserts the tooltip carries the same token-backed
 * edge — no happy-dom DOM diffing, just a scalar CSS-contract check.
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

test('canonical tooltip has a token-backed border so it does not blend into the page', () => {
    const rule = tooltipRule(CSS);
    assert.match(
        rule,
        /border:\s*1px\s+solid\s+var\(--border\)/,
        '.tooltip must declare `border: 1px solid var(--border)` (existing token, no magic value)',
    );
});

test('tooltip border uses the same design token as other floating surfaces', () => {
    // Guard against a hard-coded colour creeping in: the edge must reference
    // the shared --border token, not a literal oklch/rgb/hex value.
    const rule = tooltipRule(CSS);
    assert.doesNotMatch(
        rule,
        /border[^;]*#(?:[0-9a-f]{3,8})\b|border[^;]*oklch\(|border[^;]*rgb\(/i,
        '.tooltip border must not use a hard-coded colour literal',
    );
});
