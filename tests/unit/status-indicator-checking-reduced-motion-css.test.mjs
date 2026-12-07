/**
 * Reduced-motion resting state for the connection-checking status indicator.
 *
 * `.status-indicator.checking` (components/cards.css) loops `pulse 1s infinite`
 * for the visible "Checking..." connection state, but cards.css has no
 * prefers-reduced-motion guard and the selector is absent from the shared
 * utilities/animations.css cancellation list. Cancel the loop locally with a
 * single `animation: none !important` inside a reduced-motion media block, so
 * normal appearance (the themed amber fill and geometry) is untouched.
 *
 * Scalar stylesheet/JS text assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/components/cards.css', import.meta.url), 'utf8');
const ANIMATIONS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url), 'utf8');
const SETTINGS_JS = fs.readFileSync(
    new URL('../../src/js/modules/settings/settings-ui.js', import.meta.url), 'utf8');
const SELECTOR = '.status-indicator.checking';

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

test('the checking indicator is a visible component with an infinite pulse', () => {
    assert.match(SETTINGS_JS, /status-indicator checking/,
        'settings UI paints the visible checking indicator');
    const base = ruleBody(CSS, `${SELECTOR} {`);
    assert.match(base, /background:\s*var\(--warning\)\s*;/);
    assert.match(base, /animation:\s*pulse[^;]*\binfinite\b\s*;/);
});

test('the shared animations cancellation list does not cover this selector', () => {
    const at = ANIMATIONS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'animations.css must carry a prefers-reduced-motion block');
    const shared = blockBody(ANIMATIONS, at);
    assert.equal(shared.includes(SELECTOR), false,
        'this is a local cancellation, not a shared-list entry');
});

test('a local prefers-reduced-motion block cancels the checking pulse', () => {
    const blocks = reducedMotionBlocks(CSS);
    assert.ok(blocks.length > 0, 'cards.css must carry a prefers-reduced-motion block');
    const guards = blocks.filter((block) => block.includes(SELECTOR));
    assert.equal(guards.length, 1, `exactly one reduced-motion rule must target ${SELECTOR}`);
    assert.match(guards[0], /\.status-indicator\.checking\s*[,{]/);
    assert.match(guards[0], /animation:\s*none\s*!important\s*;/);
});

test('the guard touches no layout or colour property', () => {
    for (const block of reducedMotionBlocks(CSS)) {
        if (!block.includes(SELECTOR)) continue;
        assert.doesNotMatch(block, LAYOUT_OR_INK, 'the fix must only cancel the animation');
    }
});
