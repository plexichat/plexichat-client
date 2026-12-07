/**
 * PlexiScribe inline-code contrast regression.
 *
 * `.plexiscribe-editor code` painted its chip with `var(--border)` while
 * keeping `var(--bg-tertiary)` ink. --border is a hairline token tuned only
 * 5-9 lightness points away from --bg-tertiary in every theme (e.g. 28% vs
 * 19% in the default dark theme, 85% vs 93% in light), so the ink sat at
 * 1.06-1.29:1 on its own chip -- below WCAG AA and effectively invisible.
 *
 * The fix mirrors the sibling `.plexiscribe-editor pre` rule directly above
 * it: the same --bg-tertiary ink on the --text-primary surface clears
 * 10.36-16.43:1 in every theme. The ink token is unchanged, so `pre code`
 * (transparent chip over the pre surface) keeps the same passing pair.
 *
 * Static CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = new URL('../../src/css/features/plexiscribe.css', import.meta.url);
const css = fs.readFileSync(CSS, 'utf8');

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

test('plexiscribe inline code chip uses the AA-clearing primary surface token', () => {
    const block = blockFor('.plexiscribe-editor code');
    assert.match(block, /background:\s*var\(--text-primary\)\s*;/);
    assert.doesNotMatch(block, /background:\s*var\(--border\)\s*;/,
        'the hairline --border chip is within ~1.3:1 of the ink in every theme');
});

test('plexiscribe inline code keeps the sibling pre ink token', () => {
    const block = blockFor('.plexiscribe-editor code');
    assert.match(block, /color:\s*var\(--bg-tertiary\)\s*;/);
});

test('plexiscribe code block keeps the same ink/surface pair as inline code', () => {
    const block = blockFor('.plexiscribe-editor pre');
    assert.match(block, /background:\s*var\(--text-primary\)\s*;/);
    assert.match(block, /color:\s*var\(--bg-tertiary\)\s*;/);
});

test('code inside a plexiscribe block stays transparent over the block surface', () => {
    const block = blockFor('.plexiscribe-editor pre code');
    assert.match(block, /background:\s*none\s*;/);
});
