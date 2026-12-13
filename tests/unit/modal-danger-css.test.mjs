/**
 * Modal danger tone — scalar CSS-text assertions only.
 *
 * showAccountSuspendedModal() (src/js/ui/modal.js) emits
 * `<div class="modal-content modal-danger">` for the forced "Account
 * Suspended" dialog, but that class had no CSS rule anywhere in the committed
 * tree: the most severe, non-dismissible dialog rendered with the same neutral
 * frame as an ordinary modal while `.modal-warning` dialogs got a coloured
 * border and heading. The fix adds a token-backed `.modal-danger` rule in
 * modals.css, mirroring the warning variant with `--danger` so every theme
 * stays readable. No DOM construction / deep diff — plain string assertions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals.css');
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/ui/modal.js');

/** Declaration body of an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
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

test('the account-suspended dialog emits the danger class (non-vacuity)', () => {
    assert.match(js, /export function showAccountSuspendedModal/, 'emitter must exist');
    // The dialog also carries the state stamps the always-loaded modal CSS
    // keys on (e.g. modal-content-has-body), so only the prefix is pinned.
    assert.match(js, /class="modal-content modal-danger[ "]/, 'the forced dialog must carry modal-danger');
    assert.match(js, /data-persistent/, 'the dialog must remain a hard stop');
});

test('modal-danger panel border is token-backed with --danger', () => {
    const block = blockFor('.modal-danger');
    assert.match(block, /border:\s*2px solid var\(--danger\)\s*;/,
        'danger dialog must use the themed --danger border token');
    assert.match(variables, /--danger:/, '--danger must be a declared theme token');
});

test('modal-danger heading ink is token-backed with --danger', () => {
    const block = blockFor('.modal-danger .modal-header h2');
    assert.match(block, /color:\s*var\(--danger\)\s*;/,
        'danger dialog heading must use the themed --danger ink token');
});

test('the warning tone rule is left untouched', () => {
    assert.match(blockFor('.modal-warning'), /border:\s*2px solid var\(--warning\)\s*;/);
});
