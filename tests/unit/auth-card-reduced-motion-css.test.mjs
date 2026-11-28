/**
 * Reduced-motion resting state for the decorative auth-card entrance.
 *
 * `.auth-card` (components/cards.css) runs a one-shot `auth-card-in`
 * slide/fade on load. It is decoration only: the form is readable and usable
 * as soon as it renders. cards.css already carries a local reduced-motion
 * guard for its sibling `.status-indicator.checking` pulse, and the palette /
 * dialog / PlexiStash panel entrances are guarded too, but `.auth-card` was in
 * none of them. A scoped local guard cancels the entrance without touching the
 * card's paint or geometry.
 *
 * Scalar stylesheet text assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/components/cards.css', import.meta.url), 'utf8');
const ANIMATIONS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url), 'utf8');
const SELECTOR = '.auth-card';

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

test('auth-card entrance is a non-looping decorative slide/fade', () => {
    const base = ruleBody(CSS, `${SELECTOR} {`);
    assert.match(base, /animation:\s*auth-card-in\b/);
    assert.doesNotMatch(base, /\binfinite\b/);
    const frames = keyframeBody(CSS, 'auth-card-in');
    assert.match(frames, /opacity:\s*0\b/);
    assert.match(frames, /opacity:\s*1\b/);
    assert.match(frames, /transform:\s*none\b/);
    assert.match(frames, /transform:\s*translateY\(/);
});

test('the shared animations cancellation list does not cover the auth card', () => {
    const blocks = reducedMotionBlocks(ANIMATIONS);
    assert.ok(blocks.length > 0, 'animations.css must carry a reduced-motion block');
    for (const block of blocks) {
        assert.doesNotMatch(block, /\.auth-card\b/,
            'this must stay a local cancellation, not a shared-list entry');
    }
});

test('a local reduced-motion guard cancels only the auth-card entrance', () => {
    const blocks = reducedMotionBlocks(CSS);
    const guards = blocks.filter((block) => /\.auth-card\b/.test(block));
    assert.equal(guards.length, 1,
        'exactly one reduced-motion rule must target .auth-card');
    assert.match(guards[0], /\.auth-card\s*[,{]/);
    assert.match(guards[0], /animation:\s*none\s*!important\s*;/);
});

test('the guard touches no layout or ink property', () => {
    for (const block of reducedMotionBlocks(CSS)) {
        if (!/\.auth-card\b/.test(block)) continue;
        assert.doesNotMatch(block, LAYOUT_OR_INK, 'the fix must only cancel the animation');
    }
});
