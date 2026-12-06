/**
 * WCAG 1.4.10 reflow guard for the artifact code/text editor toolbar row.
 *
 * `.artifact-editor-toolbar` was a `display:flex` row with a fixed `gap:12px`
 * and no wrapping. ensureModal() in src/js/artifact-editor.js mounts four
 * segments in it: a labelled Language field (its select has min-width:150px),
 * a save-state status chip, a spacer and a labelled Save button. The modal
 * shell (`.artifact-editor-content`) clips overflow and narrows to 94vw, so
 * at 320px / 200% zoom the trailing Save button was pushed out of view with
 * no way to scroll. The fix lets the row wrap onto token-spaced lines
 * (`flex-wrap: wrap`, folded `gap: var(--space-xs) var(--space-3)`) while
 * every segment stays a single line. Geometry only: colours, type, padding
 * and the segment set are untouched.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/artifact-editor.css', import.meta.url),
    'utf8',
);
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/artifact-editor.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        const sels = match[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return match[2];
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('toolbar keeps its single-line flex-row chrome', () => {
    const bar = blockFor('.artifact-editor-toolbar');
    assert.match(bar, /display:\s*flex\b/, 'segments stay a flex row');
    assert.match(bar, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(bar, /padding:\s*10px 16px\s*;/, 'bar padding unchanged');
    assert.match(bar, /border-bottom:\s*1px solid var\(--border\)\s*;/, 'bottom border unchanged');
    assert.match(bar, /background:\s*var\(--bg-secondary\)\s*;/, 'bar fill unchanged');
});

test('toolbar reflows segments onto token-spaced rows instead of clipping them', () => {
    const bar = blockFor('.artifact-editor-toolbar');
    assert.match(bar, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow pane');
    assert.doesNotMatch(bar, /flex-wrap:\s*nowrap\b/);

    // Stylelint folds the gap longhands, so require the two-value shorthand
    // (row=--space-xs 4px, column=--space-3 12px = the old fixed gap) and
    // reject both unfurled longhands and hard-coded pixels.
    assert.match(
        bar,
        /(?:^|[;\s])gap:\s*var\(--space-xs\)\s+var\(--space-3\)\s*;/,
        'row and column gaps stay token-backed in folded shorthand order',
    );
    assert.doesNotMatch(bar, /\b(?:row|column)-gap\s*:/, 'gap longhands are folded');
    assert.doesNotMatch(bar, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
    assert.doesNotMatch(bar, /gap:\s*var\(--space-xs\)\s*;/, 'column gap is explicitly set');
});

test('each wrapped segment stays a single line', () => {
    // white-space is inherited, so the toolbar sets nowrap once and every
    // labelled segment inherits it (no universal-child selector).
    const bar = blockFor('.artifact-editor-toolbar');
    assert.match(bar, /white-space:\s*nowrap\b/, 'labelled segments stay atomic');
});

test('spacing tokens resolve to the old column gap and the new row gap', () => {
    assert.match(TOKENS, /--space-3:\s*12px\s*;/, '--space-3 must remain 12px');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
});

test('live markup mounts the multi-segment toolbar inside a clipped modal', () => {
    const marker = 'function ensureModal()';
    const start = JS.indexOf(marker);
    assert.notEqual(start, -1, 'missing ensureModal() in artifact-editor.js');
    const body = JS.slice(start, start + 4000);
    assert.match(body, /class="artifact-editor-toolbar" role="toolbar"/, 'toolbar mounted');
    for (const key of [
        'artifact-editor-field',
        'artifact-editor-status',
        'artifact-editor-toolbar-spacer',
    ]) {
        assert.ok(body.includes(key), `missing toolbar segment: ${key}`);
    }
    assert.match(body, /id="\$\{MODAL_ID\}-save"/, 'save button mounted');
    assert.match(body, /<select[^>]*class="form-input"/, 'language field carries a select');
    assert.match(body, /btn btn-primary/, 'labelled Save button mounted');

    const modal = blockFor('.artifact-editor-modal .modal-content.artifact-editor-content');
    assert.match(modal, /overflow:\s*hidden\s*;/, 'the modal shell clips its overflow');
    assert.match(modal, /width:\s*min\(960px,\s*94vw\)\s*;/, 'the modal narrows at phone width');
    const field = blockFor('.artifact-editor-field .form-input');
    assert.match(field, /min-width:\s*150px\s*;/, 'language select is unshrinkable');
});

test('fix is geometry-only: no colour or type token changed', () => {
    const bar = blockFor('.artifact-editor-toolbar');
    assert.doesNotMatch(bar, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    assert.doesNotMatch(bar, /font-/, 'no type token introduced');
});
