/**
 * Dialog action rows must reflow instead of overflowing.
 *
 * `.modal-actions` and `.pcx-dialog-footer` lay their buttons out in a flex
 * row, and `.btn` pins every label to one line with `white-space: nowrap`, so
 * a row's minimum width is the sum of its buttons. Neither row declared
 * `flex-wrap`. At the 320px viewport required by WCAG 1.4.10 (400% zoom), a
 * `.modal-content` is 90vw wide with `--space-lg` (24px) padding on each side
 * -- a 240px content box -- while the forced-username dialog's "Update
 * Username" + "Logout" pair is wider than that; with 200% text resizing
 * (WCAG 1.4.4) it overflows well before that. The row painted outside the
 * dialog instead of stacking. Wrapping is the smallest fix: it only applies
 * when the items no longer fit, so the normal single-row layout is unchanged.
 *
 * Static CSS/JS text assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const buttons = read('../../src/css/components/buttons.css').replace(/\/\*[\s\S]*?\*\//g, '');
const appHtml = read('../../src/app.html');
const modalJs = read('../../src/js/ui/modal.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block: ${selector}`);
}

test('the app really renders multi-button dialog action rows (non-vacuity)', () => {
    const rows = appHtml.match(/class="modal-actions"/g) || [];
    assert.ok(rows.length >= 5, `expected several static action rows, found ${rows.length}`);
    assert.match(
        modalJs,
        /id="btn-submit-forced-username"[^>]*>Update Username</,
        'the forced-username dialog emits its long primary action label',
    );
    assert.match(
        modalJs,
        /id="btn-logout-forced-username"[^>]*>Logout</,
        'and a second action beside it',
    );
});

test('button labels cannot shrink, which is why the row has to wrap', () => {
    assert.match(blockFor(buttons, '.btn'), /white-space:\s*nowrap\s*;/);
});

test('the narrow-viewport math is real: 90vw minus two --space-lg gutters', () => {
    assert.match(blockFor(css, '.modal-content'), /width:\s*90%\s*;/);
    assert.match(variables, /--space-lg:\s*var\(--space-6\)\s*;/);
    assert.match(variables, /--space-6:\s*24px\s*;/);
});

test('.modal-actions wraps instead of overflowing the dialog', () => {
    assert.match(blockFor(css, '.modal-actions'), /flex-wrap:\s*wrap\s*;/);
});

test('.pcx-dialog-footer wraps too', () => {
    assert.match(blockFor(css, '.pcx-dialog-footer'), /flex-wrap:\s*wrap\s*;/);
});

test('single-row alignment and spacing are unchanged', () => {
    const actions = blockFor(css, '.modal-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /justify-content:\s*flex-end\s*;/);
    assert.match(actions, /gap:\s*var\(--space-3\)\s*;/);
    assert.match(actions, /margin-top:\s*var\(--space-lg\)\s*;/);

    const footer = blockFor(css, '.pcx-dialog-footer');
    assert.match(footer, /display:\s*flex\s*;/);
    assert.match(footer, /justify-content:\s*flex-end\s*;/);
    assert.match(footer, /gap:\s*var\(--space-sm\)\s*;/);
    assert.match(footer, /padding:\s*0 var\(--space-lg\) var\(--space-lg\)\s*;/);
});

test('the fix introduces no colours or pixel widths', () => {
    for (const selector of ['.modal-actions', '.pcx-dialog-footer']) {
        const block = blockFor(css, selector);
        assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/);
        assert.doesNotMatch(block, /(^|\n)\s*(width|max-width|min-width):\s*\d+px\s*;/);
    }
});
