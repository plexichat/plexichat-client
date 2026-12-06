/**
 * Scalar CSS guard for the live slash-command autocomplete menu.
 *
 * listeners-composer.js emits `.autocomplete-menu.slash-command-menu` with
 * `.autocomplete-item` rows (toggling `.selected`) and a `.slash-command-empty`
 * row. Those classes had no CSS rule anywhere in the committed tree — the
 * `.slash-autocomplete*` selectors in messages.css are legacy and never
 * emitted — so the live dropdown rendered as a bare, background-less,
 * borderless list above the composer, with no row padding and no hover or
 * selection cue. The fix styles the classes that are actually emitted.
 *
 * This test reads the stylesheet and the emitter as plain text and asserts
 * only scalar declarations — no DOM, no happy-dom deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const JS = fileURLToPath(new URL('../../src/js/app/listeners-composer.js', import.meta.url));
const css = fs.readFileSync(CSS, 'utf8');
const js = fs.readFileSync(JS, 'utf8');

/** Declaration body of an exact selector (comments stripped, brace-balanced). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        assert.fail(`unbalanced CSS block for: ${selector}`);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('composer emits the live slash autocomplete classes', () => {
    assert.match(js, /className\s*=\s*['"]autocomplete-menu slash-command-menu['"]/);
    assert.match(js, /class="autocomplete-item'/);
    assert.match(js, /class="slash-command-empty"/);
    assert.match(js, /classList\.toggle\(['"]selected['"]/);
});

test('slash command menu is an elevated, token-backed surface', () => {
    const block = blockFor('.slash-command-menu');
    assert.match(block, /background:\s*var\(--bg-elevated\)\s*;/);
    assert.match(block, /border:\s*1px solid var\(--border\)\s*;/);
    assert.match(block, /box-shadow:\s*var\(--shadow-menu\)\s*;/);
    assert.match(block, /z-index:\s*var\(--z-dropdown\)\s*;/);
    assert.match(block, /max-height:/);
    assert.match(block, /overflow-y:\s*auto\s*;/);
    assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|oklch\(|\brgb\(/i,
        'the surface fill and ink must be token-backed, not a hard-coded colour literal');
});

test('slash command option rows are padded with a highlighted state', () => {
    const row = blockFor('.slash-command-menu .autocomplete-item');
    assert.match(row, /display:\s*flex\s*;/);
    assert.match(row, /padding:\s*var\(--space-2\)\s+var\(--space-3\)\s*;/);
    assert.match(row, /cursor:\s*pointer\s*;/);
    const active = blockFor('.slash-command-menu .autocomplete-item.selected');
    assert.match(active, /background:\s*var\(--bg-hover\)\s*;/);
});

test('slash command empty row is styled with a theme token', () => {
    const block = blockFor('.slash-command-menu .slash-command-empty');
    assert.match(block, /color:\s*var\(--text-muted\)\s*;/);
    assert.match(block, /padding:/);
});
