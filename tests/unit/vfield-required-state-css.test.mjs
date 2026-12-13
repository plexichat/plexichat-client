/**
 * Validated-field required-state regression.
 *
 * createValidatedField() sets aria-required="true" on the control for
 * required fields, but that state had no CSS rule in validated-fields.css:
 * required and optional fields looked identical until a failed submit.
 * Assert the rule exists and uses existing theme tokens. Text/attribute
 * assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/validated-fields.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../src/js/ui/validated-fields.js', import.meta.url), 'utf8');

const REQUIRED_SELECTOR = '.pcx-vfield-required .pcx-vfield-label::after';

/** Declaration body for an exact selector prelude (brace-balanced). */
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

test('the validated-field JS emits the required state on the control', () => {
    assert.equal(js.includes("control.setAttribute('aria-required', 'true');"), true);
    assert.match(js, /root\.classList\.add\(['"]pcx-vfield-required['"]\)/,
        'the wrapper carries the class the CSS keys on, so no :has()/attribute scan is needed');
});

test('the required state has a CSS rule with a visible marker', () => {
    assert.match(ruleFor(css, REQUIRED_SELECTOR), /content:\s*'\s\*'\s*;/);
});

test('the required marker uses an existing theme token, not a bare colour', () => {
    const rule = ruleFor(css, REQUIRED_SELECTOR);
    assert.match(rule, /color:\s*var\(--[\w-]+\)\s*;/);
    assert.doesNotMatch(rule, /#[0-9a-f]{3,8}\b|rgb\(|oklch\(|color-mix\(/i);
});
