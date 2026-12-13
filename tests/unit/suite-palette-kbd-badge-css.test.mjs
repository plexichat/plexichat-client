/**
 * Suite command-palette keycap badges.
 *
 * The palette footer pairs every shortcut with its action in a semantic
 * `<dl class="suite-palette-help">` (`↑↓ navigate`, `Enter run`), but its
 * `<kbd>` elements were the only live shortcut badges in the suite with no
 * CSS rule at all: they fell back to the UA's bare monospace text while the
 * `Esc` badge two rows above already rendered as a bordered keycap. Fold them
 * into the shared badge rule, and pin the keycap invariants that surface also
 * needs: a badge never shrinks in a flex row and never wraps its label.
 *
 * Scalar CSS-text assertions only - no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS = read('../../src/css/layout/suite-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
const JS = read('../../src/js/suite/shared/command-palette.js');
const TOKENS = read('../../src/css/base/variables.css');

/** Declaration body of the rule whose selector list starts with `anchor`. */
function blockFor(anchor) {
    const escaped = anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*,\\s*\\n[^{]*\\{`).exec(CSS);
    assert.ok(match, `missing grouped CSS rule starting with: ${anchor}`);
    const open = CSS.indexOf('{', match.index + match[0].length - 1);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${anchor}`);
    return CSS.slice(open + 1, close);
}

const badge = blockFor('.suite-palette-esc');

test('the footer key hints share the existing palette badge rule', () => {
    const selector = CSS.slice(
        CSS.lastIndexOf('\n', CSS.indexOf('.suite-palette-esc')),
        CSS.indexOf('{', CSS.indexOf('.suite-palette-esc')),
    );
    for (const target of ['.suite-palette-esc', '.suite-palette-help kbd', '.suite-palette-item-hint']) {
        assert.match(selector, new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
            `${target} must share the keycap rule`);
    }
});

test('footer key hints are real kbd elements inside the help list', () => {
    assert.match(JS, /help\.className = 'suite-palette-help'/,
        'the footer help list keeps its hook class');
    assert.match(JS, /\['↑↓', 'navigate'\], \['Enter', 'run'\]/,
        'the footer still pairs each key with its action');
    assert.match(JS, /const kbd = doc\.createElement\('kbd'\)/, 'keys render as kbd elements');
});

test('the badge is token-backed keycap chrome, not bare UA text', () => {
    assert.match(badge, /padding:\s*2px 6px\s*;/);
    assert.match(badge, /border:\s*1px solid var\(--border\)\s*;/);
    assert.match(badge, /border-radius:\s*var\(--radius-sm\)\s*;/);
    assert.match(badge, /color:\s*var\(--text-muted\)\s*;/);
    assert.match(badge, /font-family:\s*var\(--font-mono\)\s*;/);
    assert.match(badge, /font-size:\s*var\(--text-2xs\)\s*;/);
    assert.doesNotMatch(badge, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour in the badge');
    assert.doesNotMatch(badge, /rgb\(|hsl\(/i, 'no literal colour function in the badge');
});

test('a keycap keeps its label on one line and keeps its width', () => {
    assert.match(badge, /white-space:\s*nowrap\s*;/, 'multi-word hints must not wrap');
    assert.match(badge, /flex:\s*0 0 auto\s*;/, 'a badge must not shrink in the flex rows');
});

test('every badge token is declared in the theme', () => {
    for (const token of ['--border', '--radius-sm', '--text-muted', '--font-mono', '--text-2xs']) {
        assert.match(TOKENS, new RegExp(`${token}\\s*:`), `${token} must be a declared token`);
    }
});
