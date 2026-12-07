/**
 * Reduced-motion resting state for the clickable avatar hover lift.
 *
 * `.clickable-avatar` (components/avatars.css) tweens `transform` on hover,
 * but the selector has no prefers-reduced-motion guard and is absent from the
 * shared utilities/animations.css cancellation list. Cancel the tween locally
 * with `transition: none` inside a reduced-motion media block, so the resting
 * state and hover appearance (scale 1.1 + token shadow) are untouched.
 *
 * Scalar stylesheet text assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/components/avatars.css', import.meta.url), 'utf8');
const ANIMATIONS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url), 'utf8');
const SELECTOR = '.clickable-avatar';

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

const LAYOUT_INK_MOTION = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex|background|color|border|transform|box-shadow|opacity)\s*:/i;

test('the hover lift tweens a visible motion property', () => {
    const base = ruleBody(CSS, `${SELECTOR} {`);
    assert.match(base, /transition:[^;]*\btransform\b/,
        'the avatar hover lift tweens transform');
    const hover = ruleBody(CSS, `${SELECTOR}:hover {`);
    assert.match(hover, /transform:\s*scale\(1\.1\)\s*;/,
        'the hover scale is the authored static appearance');
});

test('the shared animations cancellation list does not cover this selector', () => {
    const at = ANIMATIONS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'animations.css must carry a prefers-reduced-motion block');
    assert.equal(blockBody(ANIMATIONS, at).includes(SELECTOR), false,
        'this is a local cancellation, not a shared-list entry');
});

test('a local prefers-reduced-motion block cancels only the tween', () => {
    const blocks = reducedMotionBlocks(CSS);
    assert.ok(blocks.length > 0, 'avatars.css must carry a prefers-reduced-motion block');
    const guards = blocks.filter((block) => block.includes(SELECTOR));
    assert.equal(guards.length, 1, `exactly one reduced-motion rule must target ${SELECTOR}`);
    assert.match(guards[0], /\.clickable-avatar\s*\{[^}]*transition:\s*none\s*;/);
    assert.doesNotMatch(guards[0], LAYOUT_INK_MOTION,
        'the guard must cancel motion without changing layout, ink, or geometry');
});

test('resting and hover appearance are unchanged', () => {
    const base = ruleBody(CSS, `${SELECTOR} {`);
    assert.match(base, /cursor:\s*pointer\s*;/, 'the avatar stays clickable');
    assert.match(base, /transition:\s*transform var\(--transition-fast\)/,
        'the authored transition declaration is still present for normal motion');
    assert.match(ruleBody(CSS, `${SELECTOR}:hover {`), /box-shadow:\s*var\(--shadow-base\)\s*;/,
        'the hover shadow token is untouched');
});
