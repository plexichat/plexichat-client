/**
 * Reduced-motion resting state for the inline server-reachability dot.
 *
 * `.server-status-dot.checking` loops `pulse-dot` forever (opacity 1 -> 0.3 ->
 * 1) with no reduced-motion guard in inputs.css and no entry in the shared
 * utilities/animations.css cancellation list, so a reduced-motion user still
 * gets the pulsing cycle. Cancel the loop with one `animation: none !important`
 * declaration and leave the dot's fill, geometry and cut-out contract alone.
 *
 * Scalar stylesheet-text assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);
const SELECTOR = '.server-status-dot.checking';

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.ok(open !== -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

function ruleBody(source, literal) {
    const at = source.indexOf(literal);
    assert.ok(at !== -1, `expected a rule starting with \`${literal}\``);
    return blockBody(source, at);
}

function reducedMotionBlocks(source) {
    const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
    const blocks = [];
    let match;
    while ((match = re.exec(source))) blocks.push(blockBody(source, match.index));
    return blocks;
}

const LAYOUT_OR_INK = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex|background|color|border)\s*:/i;

test('the checking dot still declares the infinite pulse', () => {
    assert.match(
        ruleBody(CSS, `${SELECTOR} {`),
        /animation:\s*pulse-dot[^;]*\binfinite\b\s*;/,
    );
});

test('pulse-dot dims at the midpoint and returns to full opacity at rest', () => {
    const keyframes = ruleBody(CSS, '@keyframes pulse-dot');
    assert.match(keyframes, /0%\s*,\s*100%\s*\{\s*opacity:\s*1\s*;?\s*\}/);
    assert.match(keyframes, /50%\s*\{\s*opacity:\s*0\.3\s*;?\s*\}/);
});

test('a prefers-reduced-motion block cancels the checking pulse', () => {
    const blocks = reducedMotionBlocks(CSS);
    assert.ok(blocks.length > 0, 'inputs.css must carry a prefers-reduced-motion block');
    const guards = blocks.filter((block) => block.includes(SELECTOR));
    assert.equal(guards.length, 1, `exactly one reduced-motion rule must target ${SELECTOR}`);
    assert.match(guards[0], /\.server-status-dot\.checking\s*[,{]/);
    assert.match(guards[0], /animation:\s*none\s*!important\s*;/);
});

test('the guard touches no layout or colour property', () => {
    for (const block of reducedMotionBlocks(CSS)) {
        if (!block.includes(SELECTOR)) continue;
        assert.doesNotMatch(block, LAYOUT_OR_INK, 'the fix must only cancel the animation');
    }
    assert.equal(CSS.includes('.server-status-dot.checking::after'), false,
        'the checking dot keeps its cut-out-free fill contract');
});
