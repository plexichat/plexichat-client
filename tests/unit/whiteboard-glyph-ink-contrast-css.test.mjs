/**
 * WCAG 1.4.11 non-text contrast regression for whiteboard Phosphor glyphs.
 *
 * templates.js mounts the template picker with `<i class="ph ...">` glyphs,
 * and the whiteboard modal title carries a Phosphor glyph, both painted via
 * `color`. `--accent` is a *fill* token: in the light theme it lands around
 * 2-3:1 on the white panel, below the 3:1 non-text floor. `--accent-ink` is
 * the theme-aware ink token (deepened in the light theme) already used by
 * every other Phosphor glyph cue in the codebase.
 *
 * Scalar/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/whiteboard.css', import.meta.url),
    'utf8',
);
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/whiteboard/templates.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector, ignoring comments. */
function ruleFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('template-picker Phosphor glyph uses theme-aware ink', () => {
    const rule = ruleFor('.whiteboard-template-btn i');
    assert.match(rule, /color:\s*var\(--accent-ink\)\s*;/, 'glyph ink must use --accent-ink');
    assert.doesNotMatch(rule, /color:\s*var\(--accent\)\s*;/, 'bare accent fill ink still present');
});

test('whiteboard title Phosphor glyph uses the same theme-aware ink', () => {
    const rule = ruleFor('.whiteboard-title-wrap i');
    assert.match(rule, /color:\s*var\(--accent-ink\)\s*;/, 'title glyph ink must use --accent-ink');
    assert.doesNotMatch(rule, /color:\s*var\(--accent\)\s*;/, 'bare accent fill ink still present');
});

test('no whiteboard rule paints ink with the bare accent fill token', () => {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    // `accent-color` is a fill property, not ink: the range control binds it
    // to --accent deliberately. Match a standalone `color` property only.
    assert.equal(
        /(?<![\w-])color:\s*var\(--accent\)\s*;/.test(plain),
        false,
        'bare accent ink declaration still present in whiteboard.css',
    );
});

test('--accent-ink is an existing token in both dark and light themes', () => {
    assert.match(TOKENS, /--accent-ink:\s*var\(--accent\)\s*;/, 'root/dark ink alias missing');
    assert.match(TOKENS, /--accent-ink:\s*color-mix\(in oklch, var\(--accent\), black 45%\)\s*;/,
        'light-theme deepened ink missing');
});

test('whiteboard JS actually mounts Phosphor glyphs on the styled picker button', () => {
    assert.match(JS, /btn\.className\s*=\s*['"]whiteboard-template-btn['"]/,
        'picker button class not emitted by templates.js');
    assert.match(JS, /<i class="ph '/, 'Phosphor glyph element not emitted');
});
