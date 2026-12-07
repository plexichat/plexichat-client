/**
 * WCAG 1.4.10 reflow guard for the PlexiSuite command-palette footer.
 *
 * `.suite-command-palette` is a fixed, width-capped overlay with
 * `overflow: hidden` (288px wide at a 320px viewport / 200% zoom). Its footer
 * is a `justify-content: space-between` flex row mounting three labelled
 * segments: the "N commands" live status, the `↑↓ navigate · Enter run`
 * shortcut list and the labelled "Keyboard shortcuts" button. With no wrapping
 * the segments compressed into one line and the trailing button was clipped by
 * the overlay. Let them wrap onto token-spaced rows, keep every labelled
 * segment on one line, and leave the chrome otherwise unchanged.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS = read('../../src/css/layout/suite-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
const JS = read('../../src/js/suite/shared/command-palette.js');
const TOKENS = read('../../src/css/base/variables.css');

function blockFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let m;
    while ((m = re.exec(CSS)) !== null) {
        const open = CSS.indexOf('{', m.index + m[0].length - 1);
        const close = CSS.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for ${selector}`);
        return CSS.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('palette still mounts the three labelled footer segments', () => {
    assert.match(JS, /footer\.className = 'suite-palette-footer'/, 'footer still rendered');
    assert.match(JS, /count\.className = 'suite-palette-count'/, 'command count segment still present');
    assert.match(JS, /help\.className = 'suite-palette-help'/, 'shortcut list segment still present');
    assert.match(JS, /shortcutsButton\.className = 'suite-palette-help-button'/, 'labelled button still present');
    assert.match(JS, /footer\.append\(count, help, shortcutsButton\)/, 'all three segments mount in one footer');
    assert.match(JS, /shortcutsButton\.textContent = 'Keyboard shortcuts'/, 'button keeps its visible label');
});

test('the palette overlay caps width and clips overflow at 320px', () => {
    const palette = blockFor('.suite-command-palette');
    assert.match(palette, /width:\s*min\(560px,\s*calc\(100vw - 32px\)\)\s*;/, 'overlay is 288px at a 320px viewport');
    assert.match(palette, /overflow:\s*hidden\b/, 'overlay clips its own overflow');
    assert.match(palette, /display:\s*flex\b/);
    assert.match(palette, /flex-direction:\s*column\b/);
});

test('palette footer keeps its space-between chrome', () => {
    const footer = blockFor('.suite-palette-footer');
    assert.match(footer, /display:\s*flex\b/);
    assert.match(footer, /justify-content:\s*space-between\b/);
    assert.match(footer, /padding:\s*8px 14px\s*;/);
    assert.match(footer, /border-top:\s*1px solid var\(--border\)\s*;/);
    assert.match(footer, /font-size:\s*var\(--text-2xs\)\s*;/);
});

test('palette footer wraps instead of clipping its trailing button', () => {
    const footer = blockFor('.suite-palette-footer');
    assert.match(footer, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow overlay');
    assert.doesNotMatch(footer, /flex-wrap:\s*nowrap\b/);
    assert.match(
        footer,
        /gap:\s*var\(--space-xs\)\s+var\(--space-sm\)\s*;/,
        'row and column gaps stay folded into one token-backed gap shorthand',
    );
    assert.doesNotMatch(footer, /gap:\s*var\(--space-sm\)\s*;/, 'single-value gap no longer collapses the row gap');
    assert.doesNotMatch(footer, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('each wrapped segment stays on a single line', () => {
    // white-space is inherited, so the footer sets nowrap once and the count,
    // shortcut list and button inherit it (no universal-child selector).
    const footer = blockFor('.suite-palette-footer');
    assert.match(footer, /white-space:\s*nowrap\b/, 'count, shortcut list and button stay atomic when wrapped');
});

test('spacing tokens keep the original column gap', () => {
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 remains 4px');
    assert.match(TOKENS, /--space-sm:\s*var\(--space-2\)\s*;/, '--space-sm aliases --space-2');
    assert.match(TOKENS, /--space-2:\s*8px\s*;/, '--space-2 remains 8px');
});

test('fix is geometry-only: no colour or type token changed', () => {
    const footer = blockFor('.suite-palette-footer');
    assert.doesNotMatch(footer, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    assert.match(footer, /color:\s*var\(--text-muted\)\s*;/, 'footer ink stays token-backed');
});
