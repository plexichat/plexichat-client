/**
 * WCAG 1.4.1 (Use of Color) regression for the disabled range control used by
 * the appearance preference form (the #font-size slider in settings.html).
 *
 * `appearance: none` strips the UA's disabled dimming, so the disabled rule
 * used to change only the track/thumb colours and the cursor: a colour-blind
 * or low-vision user could not tell a disabled slider from an enabled one.
 * The disabled state now also carries a token-backed dashed edge cue, scoped
 * to :disabled and drawn inside the box so the control keeps its geometry.
 *
 * Scalar CSS-text assertions only -- no happy-dom DOM construction or diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const INPUTS_CSS = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact `selector { ... }` rule (brace-balanced). */
function ruleBody(source, selector) {
    const marker = selector + ' {';
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in inputs.css`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced block for ${selector}`);
}

const DISABLED_RANGE = 'input[type="range"]:disabled';

test('disabled range still mutes the track and drops the pointer affordance', () => {
    const rule = ruleBody(INPUTS_CSS, DISABLED_RANGE);
    assert.match(rule, /background:\s*var\(--bg-secondary\)\s*;/, 'track uses a theme token');
    assert.match(rule, /cursor:\s*not-allowed\s*;/, 'clickable affordance is removed');
    assert.match(
        ruleBody(INPUTS_CSS, `${DISABLED_RANGE}::-webkit-slider-thumb`),
        /background:\s*var\(--text-muted\)\s*;/,
    );
});

test('disabled range carries a token-backed dashed non-colour cue', () => {
    const rule = ruleBody(INPUTS_CSS, DISABLED_RANGE);
    assert.match(
        rule,
        /outline:\s*1px dashed var\(--border-strong\)\s*;/,
        'a dashed edge survives without colour perception',
    );
    assert.doesNotMatch(
        rule,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'disabled styling must not introduce a magic colour value',
    );
});

test('the cue is layout-neutral and exclusive to the disabled state', () => {
    const rule = ruleBody(INPUTS_CSS, DISABLED_RANGE);
    assert.match(rule, /outline-offset:\s*-1px\s*;/, 'outline is drawn inside the box');
    assert.equal(
        /\b(?:width|height|padding|margin|display|position|border)\s*:/.test(rule),
        false,
        'track/thumb geometry is unchanged',
    );
    assert.equal(ruleBody(INPUTS_CSS, 'input[type="range"]').includes('outline:'), false,
        'the enabled range base rule has no dashed edge');
});
