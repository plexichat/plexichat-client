/**
 * 2FA form action rows layout guard.
 *
 * settings.html puts each 2FA form's submit/Cancel pair (Confirm & Enable
 * 2FA / Cancel in #confirm-2fa-form, Disable 2FA / Cancel in
 * #disable-2fa-form) directly in the form with no actions wrapper, and no
 * rule gave the forms a flex layout or gap. The two inline-flex .btn
 * buttons were therefore separated solely by the collapsible whitespace
 * between them in the markup (~4px), unlike the sibling .modal-actions
 * row (flex, var(--space-3) gap), the AutoMod and application editor
 * .form-actions rows, and the scheduled-message form row. Each pair is
 * now wrapped in .twofa-form-actions, laid out in settings.css as a
 * wrapping flex row with the shared --space-md token gap.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/settings.css').replace(/\/\*[\s\S]*?\*\//g, '');
const html = read('../../src/settings.html');

/** All declaration blocks for an exact standalone selector (comments stripped). */
function blocksFor(selector) {
    const marker = `${selector} {`;
    const blocks = [];
    let from = 0;
    let start;
    while ((start = css.indexOf(marker, from)) !== -1) {
        const open = css.indexOf('{', start);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        blocks.push(css.slice(open + 1, close));
        from = close + 1;
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks;
}

test('confirm-2fa form still emits Confirm/Cancel in one actions row', () => {
    const formAt = html.indexOf('id="confirm-2fa-form"');
    assert.notEqual(formAt, -1, 'the confirm 2FA form still exists');
    const rowAt = html.indexOf('<div class="twofa-form-actions">', formAt);
    assert.ok(rowAt > formAt, 'the actions row opens inside the confirm form');
    const cancelAt = html.indexOf('id="cancel-2fa-btn"', formAt);
    assert.ok(cancelAt > rowAt, 'the Cancel button is after the actions row opens');
    const row = html.slice(rowAt, cancelAt + 200);
    assert.match(row, /Confirm &amp; Enable 2FA/, 'the Confirm button is in the actions row');
    assert.match(row, /id="cancel-2fa-btn"/, 'the Cancel button is in the actions row');
});

test('disable-2fa form still emits Disable/Cancel in one actions row', () => {
    const formAt = html.indexOf('id="disable-2fa-form"');
    assert.notEqual(formAt, -1, 'the disable 2FA form still exists');
    const rowAt = html.indexOf('<div class="twofa-form-actions">', formAt);
    assert.ok(rowAt > formAt, 'the actions row opens inside the disable form');
    const rowEnd = html.indexOf('</form>', rowAt);
    const row = html.slice(rowAt, rowEnd);
    assert.match(row, /Disable 2FA/, 'the Disable button is in the actions row');
    assert.match(row, /id="cancel-disable-2fa-btn"/, 'the Cancel button is in the actions row');
});

test('2FA form actions row is a flex row with the shared gap token', () => {
    const blocks = blocksFor('.twofa-form-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the actions row must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-md\)\s*;/.test(b)),
        'the actions gap must use the shared --space-md token',
    );
});

test('2FA form actions row wraps instead of overflowing at narrow widths', () => {
    const blocks = blocksFor('.twofa-form-actions');
    assert.ok(
        blocks.some((b) => /\bflex-wrap:\s*wrap\b/.test(b)),
        'the actions row must wrap so the nowrap buttons never push past the card edge',
    );
});
