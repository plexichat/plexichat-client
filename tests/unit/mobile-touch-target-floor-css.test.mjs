/**
 * 44px mobile touch-target floor.
 *
 * The repo documents a 44px minimum for touch targets on coarse pointers
 * (src/css/components/README.md) and enforces it in responsive.css's
 * `@media (hover: none) and (pointer: coarse)` block. Two later
 * `body.mobile-layout` rules re-declared `min-width`/`min-height: 40px` on the
 * header action buttons and the composer icon buttons. Those selectors carry
 * a higher specificity than the coarse-pointer block, so on a phone the
 * effective tap target silently regressed to 40px for the most-used controls.
 *
 * Keep every mobile-layout min-size for an interactive control at or above
 * the documented floor. Scalar string assertions only: reads the stylesheet
 * directly, no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);
const FLOOR = 44;
const TOUCH_CONTROL = /\.(icon-btn|header-action-btn|mobile-nav-item|send-btn)\b/;

/** Parse rules into `{ selector, body, atRules }`, tracking @media context. */
function rulesWithContext(css) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [];
    const stack = [];
    let prelude = '';
    let i = 0;
    while (i < plain.length) {
        const ch = plain[i];
        if (ch === ';') {
            prelude = '';
            i += 1;
            continue;
        }
        if (ch === '}') {
            stack.pop();
            prelude = '';
            i += 1;
            continue;
        }
        if (ch !== '{') {
            prelude += ch;
            i += 1;
            continue;
        }
        const selector = prelude.trim();
        prelude = '';
        if (selector.startsWith('@')) {
            stack.push(selector);
            i += 1;
            continue;
        }
        let depth = 0;
        let close = i;
        for (; close < plain.length; close += 1) {
            if (plain[close] === '{') depth += 1;
            else if (plain[close] === '}') {
                depth -= 1;
                if (depth === 0) break;
            }
        }
        rules.push({ selector, body: plain.slice(i + 1, close), atRules: [...stack] });
        i = close + 1;
    }
    return rules;
}

const RULES = rulesWithContext(CSS);

/** All px min-size declarations in a rule body, keyed by property. */
function minSizes(body) {
    const sizes = [];
    for (const property of ['min-width', 'min-height']) {
        const match = new RegExp(`(?:^|[;\\s])${property}:\\s*(\\d+(?:\\.\\d+)?)px\\s*;`).exec(body);
        if (match) sizes.push({ property, px: Number(match[1]) });
    }
    return sizes;
}

test('the coarse-pointer block still declares the 44px floor', () => {
    const coarse = RULES.filter((rule) => rule.atRules.some(
        (at) => /hover:\s*none/.test(at) && /pointer:\s*coarse/.test(at),
    ));
    const iconRule = coarse.find((rule) => rule.selector.split(',').some(
        (part) => part.trim() === '.icon-btn',
    ));
    assert.ok(iconRule, 'expected .icon-btn in the coarse-pointer touch block');
    for (const { property, px } of minSizes(iconRule.body)) {
        assert.ok(px >= FLOOR, `${property} in the coarse-pointer block must stay >= ${FLOOR}px`);
    }
});

test('mobile-layout rules never shrink a touch control below the 44px floor', () => {
    const checked = [];
    for (const rule of RULES) {
        if (!/body\.mobile-layout/.test(rule.selector)) continue;
        if (!TOUCH_CONTROL.test(rule.selector)) continue;
        for (const { property, px } of minSizes(rule.body)) {
            checked.push(`${rule.selector} ${property}`);
            assert.ok(
                px >= FLOOR,
                `${rule.selector} sets ${property}: ${px}px, below the ${FLOOR}px mobile touch floor`,
            );
        }
    }
    // Non-vacuity: the header action and composer icon rules must still be seen.
    assert.ok(checked.some((entry) => entry.includes('header-action-btn')), 'header action min-size rule missing');
    assert.ok(checked.some((entry) => entry.includes('composer')), 'composer icon min-size rule missing');
});
