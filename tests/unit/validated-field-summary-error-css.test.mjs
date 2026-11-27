/**
 * The form validator (createFormValidator in src/js/ui/validated-fields.js)
 * renders a persistent role=alert summary with class `pcx-vform-summary`
 * listing every failing field. That class had no CSS rule, so the summary
 * rendered as undifferentiated body text and form-level failures were not
 * visually distinguishable. Scalar string/attribute assertions only -- no DOM
 * construction or deep diffs (see scripts/run-node-test.mjs for why).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/validated-fields.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../src/js/ui/validated-fields.js', import.meta.url), 'utf8');

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue;
        const open = source.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) return source.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found`);
}

test('the form validator emits the pcx-vform-summary error class', () => {
    assert.equal(js.includes("summary.className = 'pcx-vform-summary';"), true);
    assert.equal(js.includes("summary.setAttribute('role', 'alert');"), true);
});

test('the summary error class has a visual CSS rule using existing tokens', () => {
    const rule = ruleFor(css, '.pcx-vform-summary:not(:empty)');
    assert.equal(rule.includes('color: var(--danger);'), true);
    assert.equal(rule.includes('border: 1px solid var(--danger);'), true);
    assert.equal(rule.includes('margin-bottom: var(--space-md);'), true);
});
