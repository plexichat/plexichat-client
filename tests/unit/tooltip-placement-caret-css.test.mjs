/**
 * Regression: tooltip.js emits `pcx-tooltip--top` / `pcx-tooltip--bottom`
 * placement modifiers, but tooltips.css had no rule for either one.
 *
 * attachTooltip() sets
 *   tooltip.className = `pcx-tooltip pcx-tooltip--${placement}`;
 * with placement 'top' or 'bottom'. The bubble's left/top are written inline
 * by resolveTooltipPosition(), so the missing rules did not break spacing,
 * but nothing tied the floating surface to its trigger. tooltips.css now
 * gives each placement a token-backed caret on the anchor-facing edge.
 *
 * Scalar string / attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/tooltips.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/ui/tooltip.js', import.meta.url),
    'utf8',
);

/** Declaration body of a rule whose selector list ends at `selector`. */
function ruleFor(selector) {
    let at = -1;
    let from = 0;
    while (true) {
        const i = css.indexOf(selector, from);
        if (i === -1) break;
        from = i + 1;
        let p = i - 1;
        while (p >= 0 && /\s/.test(css[p])) p -= 1;
        if (p >= 0 && css[p] === ',') continue; // grouped selector, not this rule
        const open = css.indexOf('{', i + selector.length);
        if (open === -1) continue;
        if (css.slice(i + selector.length, open).trim() !== '') continue;
        at = i;
        let depth = 0;
        for (let k = open; k < css.length; k += 1) {
            if (css[k] === '{') depth += 1;
            else if (css[k] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, k);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    assert.notEqual(at, -1, `${selector} has no standalone CSS rule in tooltips.css`);
    throw new Error(`unreachable for ${selector}`);
}

test('tooltip.js emits top and bottom placement modifier classes', () => {
    assert.match(js, /tooltip\.className = `pcx-tooltip pcx-tooltip--\$\{placement\}`/);
    assert.match(js, /placement = 'top'/, 'top is the default placement');
    assert.match(js, /'top'\|'bottom'/, 'bottom is a supported placement');
});

test('both emitted placement modifiers now have CSS rules', () => {
    assert.ok(ruleFor('.pcx-tooltip--top::after').trim().length > 0);
    assert.ok(ruleFor('.pcx-tooltip--bottom::after').trim().length > 0);
});

test('shared caret uses existing tokens and no hard-coded colour', () => {
    const shared = css.match(
        /\.pcx-tooltip--top::after\s*,\s*\.pcx-tooltip--bottom::after\s*\{([\s\S]*?)\}/,
    );
    assert.ok(shared, 'a shared caret rule must cover both placements');
    const body = shared[1];
    assert.match(body, /content:\s*""\s*;/);
    assert.match(body, /position:\s*absolute\s*;/);
    assert.match(body, /left:\s*50%\s*;/);
    assert.match(body, /background:\s*var\(--bg-elevated\)\s*;/);
    assert.match(body, /border:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/, 'no hex colour literals');
    assert.doesNotMatch(body, /\brgba?\(/, 'no raw rgb colour literals');
});

test('carets sit on the anchor-facing edge for each placement', () => {
    const top = ruleFor('.pcx-tooltip--top::after');
    const bottom = ruleFor('.pcx-tooltip--bottom::after');
    assert.match(top, /bottom:\s*-4px\s*;/);
    assert.match(bottom, /top:\s*-4px\s*;/);
    assert.match(top, /border-top:\s*0\s*;/);
    assert.match(bottom, /border-bottom:\s*0\s*;/);
});
