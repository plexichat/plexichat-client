/**
 * The `.plexisuite-skeleton::after` shimmer band must contrast with its own
 * base so the sweep is actually visible on the dark theme.
 *
 * The skeleton tile is painted with `--bg-secondary`. launcher.css (owned by
 * a separate workstream) highlights it with a 30% mix of `--bg-primary`, the
 * darkest surface token -- darker than the base on the dark theme -- so the
 * band reads as an invisible smudge. suite-workspace-fixes.css is the
 * designated "after-file" for patching launcher.css defects without editing
 * the owner's stylesheet, so it re-highlights with `--text-muted`, the ink
 * token every sibling shimmer uses (card-thumb shimmer in launcher.css,
 * `.skeleton` in utilities/animations.css).
 *
 * Read the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const FIXES_CSS = fileURLToPath(new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url));
const css = fs.readFileSync(FIXES_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('skeleton shimmer override exists and uses a contrasting ink token', () => {
    const block = blockFor('.plexisuite-skeleton::after');
    assert.match(
        block,
        /background:[\s\S]*?linear-gradient\([\s\S]*?color-mix\(\s*in\s+srgb,\s*var\(--text-muted\)\s+14%,\s*transparent\s*\)/,
        'the shimmer band must mix --text-muted so it contrasts with the --bg-secondary base',
    );
});

test('skeleton shimmer override never uses a background token', () => {
    const block = blockFor('.plexisuite-skeleton::after');
    assert.doesNotMatch(
        block,
        /color-mix\(\s*in\s+srgb,\s*var\(--bg-(?:primary|secondary|hover)\)/,
        'a background token cannot highlight a skeleton painted from the same palette',
    );
});

test('the shimmer override is scoped to the ::after pseudo-element only', () => {
    assert.match(css, /\.plexisuite-skeleton::after\s*\{/,
        'the override must target only the shimmer layer, not the skeleton base');
});
