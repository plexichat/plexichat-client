/**
 * WCAG 1.4.10 reflow guard for the PlexiStash inline rename editor.
 *
 * `.plexistash-inline-rename` was an `inline-flex` row with a fixed 6px gap
 * and no wrapping. beginRename() (workspace.js) swaps the workspace toolbar
 * title for this editor: a 12rem-minimum name input followed by two icon+label
 * command buttons (Save / Cancel, built by dialogs.js `button()`) and a live
 * validation hint. The PlexiStash pane narrows inside the 232px-sidebar grid
 * and the embedded suite lane at 320px / 200% zoom, so the buttons broke
 * alignment against the input. Let the segments wrap onto token-spaced rows
 * while keeping one row whenever they fit; each labelled segment stays one
 * line. Geometry only: colours, type, padding and the segment set stay.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS = read('../../src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = read('../../src/css/base/variables.css');
const JS = read('../../src/js/suite/apps/plexistash/dialogs.js');
const WORKSPACE = read('../../src/js/suite/apps/plexistash/workspace.js');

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

function blockContaining(needle) {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(CSS)) !== null) {
        if (m[1].includes(needle)) return m[2];
    }
    assert.fail(`missing CSS rule containing: ${needle}`);
}

test('inline rename still mounts the input and two icon+label commands', () => {
    assert.match(JS, /form\.className = 'plexistash-inline-rename';/, 'editor still rendered');
    assert.match(JS, /input\.className = 'form-input plexistash-inline-rename-input';/, 'name input still present');
    assert.match(JS, /const save = button\('Save', 'check', 'btn-primary'\);/, 'Save command still mounted');
    assert.match(JS, /const cancel = button\('Cancel', 'x'\);/, 'Cancel command still mounted');
    assert.match(JS, /btn\.append\(icon\(iconName\), document\.createTextNode\(` \$\{label\}`\)\);/,
        'button() still builds an icon + label segment');
    assert.match(JS, /hint\.className = 'plexistash-inline-rename-hint';/, 'validation hint still present');
    assert.match(JS, /form\.append\(input, save, cancel, hint\);/, 'all four segments mount in one row');
    assert.match(WORKSPACE, /const editor = createInlineRename\(\{/, 'beginRename still swaps in the editor');
    assert.match(WORKSPACE, /toolbar\.insertBefore\(editor, renameBtn\.nextSibling\);/, 'editor still lives in the workspace toolbar');
});

test('editor stays an inline-flex row with unchanged chrome', () => {
    const row = blockFor('.plexistash-inline-rename');
    assert.match(row, /display:\s*inline-flex\b/);
    assert.match(row, /align-items:\s*center\b/);
    assert.match(row, /min-width:\s*0\s*;/, 'host row can still shrink in the toolbar');
    const input = blockFor('.plexistash-inline-rename-input');
    assert.match(input, /min-width:\s*12rem\s*;/);
    assert.match(input, /max-width:\s*24rem\s*;/);
    assert.match(input, /font-size:\s*var\(--text-lg\)\s*;/);
});

test('editor reflows instead of pushing its buttons past the pane edge', () => {
    const row = blockFor('.plexistash-inline-rename');
    assert.match(row, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow pane');
    assert.doesNotMatch(row, /flex-wrap:\s*nowrap\b/);
    assert.match(row, /gap:\s*var\(--space-xs,\s*6px\)\s+var\(--space-xs,\s*6px\)\s*;/, 'row and column gaps stay token-backed via the normalised shorthand');
    assert.doesNotMatch(row, /gap:\s*var\(--space-xs,\s*6px\)\s*;/, 'both row and column gaps are explicitly set');
    assert.doesNotMatch(row, /(?:^|[;\s])gap:\s*6px\s*;/, 'no bare fixed pixel gap remains');
});

test('each icon+label command stays a single line', () => {
    const buttons = blockContaining('.plexistash-inline-rename .plexistash-dialog-btn');
    assert.match(buttons, /white-space:\s*nowrap\b/, 'icon+label buttons stay atomic while the row wraps');
});

test('spacing token resolves to the original gap', () => {
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 remains 4px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
});

test('the host pane narrows inside the file-manager grid', () => {
    const grid = blockFor('.plexistash-filemanager');
    assert.match(grid, /grid-template-columns:\s*232px minmax\(0, 1fr\)\s*;/, 'main pane can narrow');
});

test('fix is geometry-only: no colour or type token changed', () => {
    for (const selector of ['.plexistash-inline-rename']) {
        const block = blockFor(selector);
        assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
        const fills = [...block.matchAll(/\b(?:color|background):\s*([^;]+);/g)];
        for (const decl of fills) {
            assert.match(decl[1], /^var\(/, 'colour and fill stay token-backed');
        }
    }
});
