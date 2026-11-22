/**
 * Inline code foreground regression.
 *
 * The base `code` rule paints a dark `--bg-tertiary` chip but used to leave
 * `color` unset, so inline code inherited whatever ink its container had. In
 * muted/secondary copy (settings helper rows, message search hints) that
 * meant dimmed `--text-muted`/`--text-secondary` text on the dark chip instead
 * of the `--text-primary` ink the dedicated settings code rules already use.
 * Pinning the base rule to `--text-primary` keeps code legible in every
 * context and flips automatically with the theme.
 *
 * Static CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = new URL('../../src/css/base/typography.css', import.meta.url);
const css = fs.readFileSync(CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('base inline-code rule uses the theme-aware primary ink token', () => {
    const block = blockFor('code');
    assert.match(block, /color:\s*var\(--text-primary\)\s*;/);
    assert.doesNotMatch(block, /color:\s*#[0-9a-f]{3,8}\b/i);
});

test('base inline-code rule keeps its theme-aware background chip', () => {
    const block = blockFor('code');
    assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/);
});

test('code blocks keep the transparent inner code background', () => {
    const block = blockFor('pre code');
    assert.match(block, /background:\s*none\s*;/);
});
