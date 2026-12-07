/**
 * Reduced-motion resting state for the alpha-tester profile badge icon.
 *
 * base/reset.css clamps every animation to a single 0.01ms iteration under
 * `prefers-reduced-motion: reduce`. `.profile-badge[title*="Alpha"] .badge-icon`
 * loops `pulse-glow` forever, but `utilities/effects.css` is imported AFTER
 * `features/profile.css` and declares a second `@keyframes pulse-glow` that
 * wins the name: opacity 0.6 -> 1 -> 0.6. The loop therefore ends at
 * opacity(0.6) while `.badge-icon` rests at opacity(1). Clamping parks the
 * badge icon permanently dimmed -- the same resting-pose bug the PCX spinner
 * loops and the typing dots had. Cancel the loop so the icon drops back onto
 * its un-animated style without changing layout.
 *
 * Scalar CSS-contract checks only: read the stylesheets as text and assert
 * (a) the effective keyframe end differs from the resting style, (b) the loop
 * is infinite and has no local reduced-motion guard, and (c) the global
 * reduced-motion block cancels it with one `animation: none !important` that
 * touches no layout property.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function read(rel) {
    return fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
}

const ANIMATIONS_CSS = read('src/css/utilities/animations.css');
const PROFILE_CSS = read('src/css/features/profile.css');
const EFFECTS_CSS = read('src/css/utilities/effects.css');
const ENTRY_CSS = read('src/css/entry-main.css');

const SELECTOR = '.profile-badge[title*="Alpha"] .badge-icon';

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

function ruleBodyAt(source, literal) {
    const at = source.indexOf(literal);
    assert.ok(at !== -1, `expected a rule starting with \`${literal}\``);
    return blockBody(source, at);
}

function keyframeBody(source, name) {
    const at = source.indexOf(`@keyframes ${name}`);
    assert.ok(at !== -1, `expected @keyframes ${name}`);
    return blockBody(source, at);
}

function reducedMotionBlock() {
    const at = ANIMATIONS_CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'animations.css must carry a prefers-reduced-motion block');
    return blockBody(ANIMATIONS_CSS, at);
}

function hasReducedMotionGuard(source) {
    return /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(source);
}

const LAYOUT_PROPS = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex)\s*:/i;

test('effects.css redefines pulse-glow after profile.css, so its keyframes win', () => {
    assert.ok(
        ENTRY_CSS.indexOf("'./features/profile.css'") < ENTRY_CSS.indexOf("'./utilities/effects.css'"),
        'effects.css must be imported after profile.css for the override to apply',
    );

    const profileKeyframes = keyframeBody(PROFILE_CSS, 'pulse-glow');
    const effectsKeyframes = keyframeBody(EFFECTS_CSS, 'pulse-glow');
    assert.match(profileKeyframes, /0%\s*,\s*100%\s*\{\s*opacity:\s*1\s*;?\s*\}/);
    assert.match(effectsKeyframes, /0%\s*,\s*100%\s*\{\s*opacity:\s*0\.6\s*;?\s*\}/);
    assert.match(effectsKeyframes, /100%\s*\{\s*opacity:\s*0\.6/,
        'the effective loop ends dimmed at opacity(0.6)');
});

test('the badge icon rests opaque but loops forever with no local guard', () => {
    const base = ruleBodyAt(PROFILE_CSS, SELECTOR);
    assert.match(base, /animation:\s*pulse-glow[^;]*infinite\s*;/);
    assert.doesNotMatch(base, /\bopacity\s*:/,
        'the icon rests at opacity(1) because opacity is not set bare');

    const iconBase = ruleBodyAt(PROFILE_CSS, '.badge-icon');
    assert.doesNotMatch(iconBase, /\bopacity\s*:/);

    for (const source of [PROFILE_CSS, EFFECTS_CSS]) {
        assert.equal(hasReducedMotionGuard(source) && source.includes('badge-icon'), false,
            'no local reduced-motion guard may already cover the badge icon');
    }
});

test('reduced-motion cancels the badge pulse with animation: none', () => {
    const block = reducedMotionBlock();
    assert.ok(block.includes(SELECTOR), `reduced-motion block must include ${SELECTOR}`);

    const selectorRe = /\.profile-badge\[title\*="Alpha"\]\s+\.badge-icon\s*[,{]/;
    assert.match(block, selectorRe);
    assert.match(block, /animation:\s*none\s*!important\s*;/);
});

test('the guard leaves layout untouched and keeps the earlier coverage', () => {
    const block = reducedMotionBlock();
    const guard = block.slice(block.indexOf('animation: none !important'));
    assert.doesNotMatch(guard, LAYOUT_PROPS, 'the fix must not set any layout property');

    for (const selector of [
        '.ambient-bg::before',
        '.ambient-bg::after',
        '.recording-dot',
        '.voice-indicator-icon',
        '.skeleton',
        '.attachment-preview.loading',
        '.pcx-morph',
        '.pcx-dots span',
        '.typing-dots span',
        '.pcx-sweep .trail-2',
    ]) {
        assert.ok(block.includes(selector), `pre-existing reduced-motion coverage for ${selector} was lost`);
    }
});
