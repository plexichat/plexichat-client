/**
 * WCAG 1.4.11 non-text contrast regression for the PlexiBoard presence chip.
 *
 * src/js/whiteboard/collab.js renders every remote participant as a
 * `<span class="whiteboard-participant">` in the theme-aware toolbar roster.
 * The chip surface/edge were bare white-alpha literals (rgb(255 255 255 /
 * 0.06) and /0.08) tuned for the dark board only: in the light theme the
 * toolbar is `--bg-tertiary` (oklch(93%)) / `--bg-secondary` (oklch(100%)),
 * so a white wash at 6-8% is invisible and the chip has no discernible
 * boundary. features/whiteboard.css now binds the fill and edge to the
 * existing theme-aware --bg-hover / --border-strong tokens (with
 * --bg-tertiary / --border fallbacks); layout and themed ink are untouched.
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
const JS = readFileSync(
    new URL('../../src/js/whiteboard/collab.js', import.meta.url),
    'utf8',
);
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector, comments stripped. */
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

test('whiteboard JS emits the presence chip state class', () => {
    assert.match(JS, /chip\.className\s*=\s*["']whiteboard-participant["']/,
        'collab.js must emit the .whiteboard-participant chip');
    assert.match(JS, /dot\.className\s*=\s*["']whiteboard-participant-dot["']/,
        'collab.js must emit the presence dot inside the chip');
});

test('the emitted chip has a CSS rule with a themed surface and edge', () => {
    const rule = ruleFor('.whiteboard-participant');
    assert.match(rule, /background:\s*var\(--bg-hover,\s*var\(--bg-tertiary\)\)\s*;/,
        'chip fill must use --bg-hover with --bg-tertiary fallback');
    assert.match(rule, /border:\s*1px solid var\(--border-strong,\s*var\(--border\)\)\s*;/,
        'chip edge must use --border-strong with --border fallback');
});

test('the chip rule carries no bare low-contrast colour literals', () => {
    const rule = ruleFor('.whiteboard-participant');
    assert.equal(/#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i.test(rule), false,
        'the presence chip must not paint its surface/edge with magic colour values');
    assert.equal(/rgb\(\s*255\s+255\s+255/.test(rule), false,
        'the old white-alpha wash/edge must be gone from the chip rule');
});

test('chip layout and themed ink remain untouched', () => {
    const rule = ruleFor('.whiteboard-participant');
    assert.match(rule, /display:\s*inline-flex\s*;/, 'chip layout must be preserved');
    assert.match(rule, /white-space:\s*nowrap\s*;/, 'chip name must stay on one line');
    assert.match(rule, /color:\s*var\(--text-secondary\)\s*;/,
        'chip ink must stay on the theme-aware --text-secondary token');
});

test('the referenced tokens are existing theme-aware design tokens', () => {
    for (const token of ['--bg-hover', '--bg-tertiary', '--border-strong', '--border']) {
        assert.match(TOKENS, new RegExp(`${token}\\s*:`), `${token} must be declared by the palette`);
    }
    assert.ok((TOKENS.match(/--bg-hover\s*:/g) || []).length >= 2,
        '--bg-hover must be declared in more than one theme');
    assert.ok((TOKENS.match(/--border-strong\s*:/g) || []).length >= 2,
        '--border-strong must be declared in more than one theme');
});

test('other fixed whiteboard surfaces remain intact', () => {
    assert.match(CSS, /\.whiteboard-tool-btn\.active\s*\{[^}]*var\(--accent-soft/,
        'tool active-state token fix must remain intact');
    assert.match(CSS, /\.whiteboard-title-wrap i\s*\{[^}]*color:\s*var\(--accent-ink\)/,
        'glyph ink fix must remain intact');
    assert.match(CSS, /\.whiteboard-tool-btn:disabled\s*\{[^}]*outline:\s*1px dashed/,
        'disabled non-colour cue must remain intact');
});
