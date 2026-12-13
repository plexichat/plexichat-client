/**
 * Reduced-motion resting state for the notification-dropdown entrance.
 *
 * `.notification-dropdown` (layout/header.css) runs a one-shot
 * `dropdown-in` slide/fade. It is decoration only: the dropdown is readable
 * and usable as soon as it renders. Comparable popover entrances — the
 * context menu, the dialog panel and the palette panel — already carry
 * local prefers-reduced-motion guards, but this dropdown did not. A scoped
 * local guard cancels only that entrance; the keyframe `to` frame is the
 * authored resting style, so paint and geometry are unchanged.
 *
 * Scalar stylesheet text assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/layout/header.css', import.meta.url), 'utf8');
const SELECTOR = '.notification-dropdown';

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

function keyframeBody(source, name) {
    const at = source.indexOf(`@keyframes ${name}`);
    assert.ok(at !== -1, `expected @keyframes ${name}`);
    return blockBody(source, at);
}

function reducedMotionBlocks(source) {
    const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
    const blocks = [];
    let match;
    while ((match = re.exec(source))) blocks.push(blockBody(source, match.index));
    return blocks;
}

const LAYOUT_OR_INK = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex|opacity|transform|background|color|border)\s*:/i;

test('notification-dropdown entrance is a one-shot decorative slide/fade', () => {
    const base = ruleBody(CSS, `${SELECTOR} {`);
    assert.match(base, /animation:\s*dropdown-in\b/);
    assert.doesNotMatch(base, /\binfinite\b/);
    const frames = keyframeBody(CSS, 'dropdown-in');
    assert.match(frames, /opacity:\s*0\b/);
    assert.match(frames, /opacity:\s*1\b/);
    assert.match(frames, /transform:\s*none\b/);
    assert.match(frames, /transform:\s*translateY\(-4px\)\s*scale\(0\.98\)/);
});

test('a local reduced-motion guard cancels only the notification-dropdown entrance', () => {
    const blocks = reducedMotionBlocks(CSS);
    const guards = blocks.filter((block) => /\.notification-dropdown\b/.test(block));
    assert.equal(guards.length, 1,
        'exactly one reduced-motion rule must target .notification-dropdown');
    assert.match(guards[0], /\.notification-dropdown\s*\{/);
    assert.match(guards[0], /animation:\s*none\s*;/);
});

test('the guard touches no layout or ink property', () => {
    for (const block of reducedMotionBlocks(CSS)) {
        if (!/\.notification-dropdown\b/.test(block)) continue;
        assert.doesNotMatch(block, LAYOUT_OR_INK, 'the fix must only cancel the animation');
    }
});
