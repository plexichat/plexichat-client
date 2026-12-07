/**
 * Form-field label weight consistency guard.
 *
 * Four form label systems render the same kind of "label above a text input":
 *   - .form-group label       (login / register / settings / 2FA / reset)
 *   - .pcx-vfield-label       (validated fields)
 *   - .pcx-dialog-input-label (confirm-with-input dialogs)
 *   - .pcx-prompt-label       (prompt dialogs)
 *
 * Colour (--text-secondary) and size (--text-sm) matched across all four, but
 * .form-group label was the lone outlier at a magic `font-weight: 500` while
 * every sibling rendered at 600 — so the primary auth/settings labels read as
 * visibly thinner than otherwise identical labels. Pin it to the existing
 * --weight-semibold token (600) so the family shares one weight.
 *
 * Static string/scalar CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const inputs = read('../../src/css/components/inputs.css');
const variables = read('../../src/css/base/variables.css');
const validated = read('../../src/css/components/validated-fields.css');
const dialogStack = read('../../src/css/components/dialog-stack.css');
const modals = read('../../src/css/components/modals.css');

/** Declaration block for an exact selector, with comments stripped. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

/** A weight is consistent if it is the token or the literal it resolves to. */
const SEMIBOLD = /font-weight:\s*(?:var\(--weight-semibold\)|600)\s*;/;

test('--weight-semibold token exists and resolves to 600', () => {
    assert.match(
        variables,
        /--weight-semibold:\s*600\s*;/,
        'expected the existing semibold weight token to be defined',
    );
});

test('.form-group label uses the semibold weight token', () => {
    const block = blockFor(inputs, '.form-group label');
    assert.match(
        block,
        /font-weight:\s*var\(--weight-semibold\)\s*;/,
        'the primary form label must use the shared --weight-semibold token',
    );
    assert.doesNotMatch(
        block,
        /font-weight:\s*500\s*;/,
        'the magic 500 weight made login/register/settings labels thinner than siblings',
    );
});

test('.form-group label keeps its colour and size (no contrast regression)', () => {
    const block = blockFor(inputs, '.form-group label');
    assert.match(block, /color:\s*var\(--text-secondary\)\s*;/);
    assert.match(block, /font-size:\s*var\(--text-sm\)\s*;/);
});

test('all sibling form labels render at the same semibold weight', () => {
    assert.match(blockFor(validated, '.pcx-vfield-label'), SEMIBOLD);
    assert.match(blockFor(dialogStack, '.pcx-dialog-input-label'), SEMIBOLD);
    assert.match(blockFor(modals, '.pcx-prompt-label'), SEMIBOLD);
});
