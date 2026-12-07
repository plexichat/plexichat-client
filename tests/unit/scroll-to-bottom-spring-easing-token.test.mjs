/**
 * Focused regression: the visible scroll-to-bottom affordance must use the
 * design-system spring easing token for its overshoot "pop" instead of a raw
 * cubic-bezier literal. The raw easing had no link to the shared motion
 * tokens, so retuning --ease-spring left this one control behind.
 *
 * String/scalar assertions on the CSS declarations only — no happy-dom DOM
 * construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const VARIABLES_CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/base/variables.css', import.meta.url)),
    'utf8',
);
const RESET_CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/base/reset.css', import.meta.url)),
    'utf8',
);

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
    const start = CSS.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return CSS.slice(open + 1, close);
}

test('design system defines the spring easing used for overshoot pops', () => {
    assert.match(
        VARIABLES_CSS,
        /--ease-spring:\s*cubic-bezier\(0\.34,\s*1\.4,\s*0\.64,\s*1\)\s*;/,
    );
});

test('scroll-to-bottom button uses the spring easing token, not a raw bezier', () => {
    const rule = blockStartingWith('.scroll-to-bottom-btn');
    const transition = rule.match(/transition:\s*([^;]+);/);
    assert.ok(transition, 'scroll-to-bottom button must have a transition declaration');
    assert.match(transition[1], /var\(--ease-spring\)/, 'transition must use the spring easing token');
    assert.doesNotMatch(transition[1], /cubic-bezier\(/, 'no raw cubic-bezier easing literal');
    assert.doesNotMatch(transition[1], /(?:^|[\s,])ease(?=[\s;,]|$)/, 'no bare ease keyword');
    assert.doesNotMatch(CSS, /cubic-bezier\(0\.175,\s*0\.885,\s*0\.32,\s*1\.275\)/, 'raw easing fully removed');
});

test('reduced-motion behaviour is left intact', () => {
    assert.match(RESET_CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    assert.match(RESET_CSS, /transition-duration:\s*0\.01ms\s*!important/);
});
