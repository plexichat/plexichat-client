/**
 * Invalid shared dialog text inputs need a non-colour cue.
 *
 * `confirmWithInput` (ui/dialog-stack.js) and `showPrompt` (ui/prompt.js) flag
 * their field with `aria-invalid="true"` when a submitted value is rejected.
 * Both `[aria-invalid='true']` rules only swapped the border to --danger, so
 * the field-level state was conveyed by colour alone (WCAG 1.4.1) - the same
 * gap already closed for `.form-group` controls and `.pcx-vfield-control` with
 * a dashed outline. Assert the dashed shape cue exists on the invalid rules
 * only. Reads stylesheets as text: no happy-dom, scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(css, selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

const cases = [
    {
        file: '../../src/css/components/dialog-stack.css',
        base: '.pcx-dialog-input',
        invalid: ".pcx-dialog-input[aria-invalid='true']",
    },
    {
        file: '../../src/css/components/modals.css',
        base: '.pcx-prompt-input',
        invalid: ".pcx-prompt-input[aria-invalid='true']",
    },
];

for (const { file, base, invalid } of cases) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');

    test(`${file}: invalid field keeps the themed danger border`, () => {
        assert.match(
            blockFor(css, invalid),
            /border-color:\s*var\(--danger\)\s*;/,
            'the existing error border colour must be preserved',
        );
    });

    test(`${file}: invalid field adds a dashed non-colour outline`, () => {
        const block = blockFor(css, invalid);
        assert.match(
            block,
            /outline:\s*1px dashed var\(--danger\)\s*;/,
            'invalid state must add a dashed outline, not rely on colour alone',
        );
        assert.match(block, /outline-offset:\s*1px\s*;/, 'outline must clear the border');
    });

    test(`${file}: the resting field carries no error outline`, () => {
        assert.doesNotMatch(
            blockFor(css, base),
            /dashed/,
            'the dashed cue must stay scoped to the invalid state',
        );
    });
}
