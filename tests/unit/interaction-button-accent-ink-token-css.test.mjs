/**
 * WCAG 1.4.3 contrast regression for bot-message interaction buttons.
 *
 * `src/js/bot-interaction.js` renders every bot button as
 * `<button class="interaction-button style-N">`. The accent variant
 * (`.interaction-button.style-1`) painted its label with a literal `white`
 * on `--accent`, which fails AA on the default teal (~2.8:1) while the
 * design system's label-on-accent token (`--color-primary-contrast`, black)
 * clears AA on every accent chip. The literal also ignored per-theme accent
 * shifts (dark / light / midnight / abyss / forest / ocean / sunset / nord).
 * features/messages.css now binds the ink to that token, leaving the themed
 * accent fill/edge untouched. The success/danger styles (style-3/style-4)
 * carried the same literal-white defect on their semantic fills and now use
 * the theme-aware page ink (see theme-sunset-semantic-fill-ink-contrast).
 *
 * Scalar/attribute assertions only - no happy-dom DOM deep-diff, no screenshot.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/bot-interaction.js', import.meta.url),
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

test('bot JS emits the interaction-button style state class', () => {
    assert.match(JS, /class="interaction-button style-'/,
        'bot-interaction.js must emit the .interaction-button.style-N class');
});

test('the accent style rule binds label ink to the themed contrast token', () => {
    const rule = ruleFor('.interaction-button.style-1');
    assert.match(rule, /background:\s*var\(--accent\)\s*;/,
        'accent fill stays on the themed accent token');
    assert.match(rule, /border-color:\s*var\(--accent\)\s*;/,
        'accent edge stays on the themed accent token');
    assert.match(rule, /color:\s*var\(--color-primary-contrast\)\s*;/,
        'label ink must use the label-on-accent design token');
});

test('the accent rule carries no bare colour literal', () => {
    const rule = ruleFor('.interaction-button.style-1');
    assert.equal(/#(?:[0-9a-f]{3,8})\b|\boklch\(|\brgba?\(|\bhsla?\(|\bwhite\b/i.test(rule), false,
        'the accent button must not paint its label with a magic colour value');
});

test('the referenced ink token is an existing design token', () => {
    assert.match(TOKENS, /--color-primary-contrast\s*:/,
        '--color-primary-contrast must be declared by the palette');
    assert.match(TOKENS, /--accent\s*:/, '--accent must be declared by the palette');
    assert.ok((TOKENS.match(/--accent\s*:/g) || []).length >= 2,
        '--accent must be declared in more than one theme');
});

test('neighbouring interaction-button states remain intact', () => {
    // White on the dark-theme semantic fills was ~2.15:1 (success) /
    // ~3.43:1 (danger); both styles now use the theme-aware page ink.
    assert.match(ruleFor('.interaction-button.style-3'), /color:\s*var\(--bg-primary\)\s*;/,
        'success style uses the theme-aware page ink');
    assert.match(ruleFor('.interaction-button.style-4'), /color:\s*var\(--bg-primary\)\s*;/,
        'danger style uses the theme-aware page ink');
    assert.match(ruleFor('.interaction-button.loading'), /color:\s*transparent\s*;/,
        'loading state keeps its hidden label');
});
