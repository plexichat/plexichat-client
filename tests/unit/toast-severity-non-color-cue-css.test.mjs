/**
 * WCAG 1.4.1 (Use of Color) regression for one-shot toast severity.
 *
 * `showToast(message, type)` puts the severity only in the class name
 * (`toast success` / `error` / `warning` / `info`). The message itself is an
 * arbitrary text node created by the caller, so it does not name the severity,
 * and toast.css distinguished the four types solely by the `border-left`
 * colour. In greyscale (or for a colour-blind user) every toast looked the
 * same, making an error indistinguishable from a success.
 *
 * The fix adds a small shape marker via ::before - disc / square / triangle /
 * diamond - using existing design tokens. Colours and the existing border are
 * untouched; this test reads the stylesheet text only (string/boolean, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/toast.css', import.meta.url),
    'utf8',
);

/** Declaration block for a whole selector, skipping comma-grouped matches. */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        // Ignore this selector when it is one item of a grouped prelude.
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in toast.css`);
}

test('toast types keep their original colour tokens and border (no restyle)', () => {
    assert.equal(ruleFor('.toast.success').includes('border-left: 4px solid var(--success)'), true);
    assert.equal(ruleFor('.toast.error').includes('border-left: 4px solid var(--error)'), true);
    assert.equal(ruleFor('.toast.warning').includes('border-left: 4px solid var(--warning)'), true);
    assert.equal(ruleFor('.toast.info').includes('border-left: 4px solid var(--accent)'), true);
});

test('every toast type shares a marker layer', () => {
    const marker = [
        '.toast.success::before',
        '.toast.error::before',
        '.toast.warning::before',
        '.toast.info::before',
    ].join(',\n');
    const body = ruleFor(marker);
    assert.equal(body.includes("content: '';"), true);
    assert.equal(body.includes('display: inline-block;'), true);
    assert.equal(body.includes('vertical-align: middle;'), true);
});

test('each severity has a distinct non-colour shape', () => {
    const success = ruleFor('.toast.success::before');
    assert.equal(success.includes('border-radius: var(--radius-full)'), true,
        'success needs a disc');

    const error = ruleFor('.toast.error::before');
    assert.equal(error.includes('background: var(--error)'), true);
    assert.equal(error.includes('border-radius'), false,
        'error must stay a hard-edged square to differ from the success disc');

    const warning = ruleFor('.toast.warning::before');
    assert.equal(warning.includes('border-bottom: 9px solid var(--warning)'), true);
    assert.equal(warning.includes('border-left: 5px solid transparent'), true,
        'warning needs a triangle, not a filled block');

    const info = ruleFor('.toast.info::before');
    assert.equal(info.includes('transform: rotate(45deg)'), true,
        'info needs a diamond');
});

test('marker is scoped to one-shot toasts only', () => {
    // `.pcx-toast` is a flex column; an unscoped `.toast::before` would become a
    // stray row above the message, so the marker must never be defined there.
    assert.equal(css.includes('.toast::before'), false);
});
