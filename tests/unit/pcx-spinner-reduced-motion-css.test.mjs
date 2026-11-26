/**
 * Reduced-motion resting state for the PCX spinner loops.
 *
 * base/reset.css clamps every animation to a single 0.01ms iteration under
 * `prefers-reduced-motion: reduce`. For loops whose last frame is not the
 * element's own un-animated style, that clamp parks the element in a pose it
 * would never otherwise have: the bouncing dots stay shrunken and dimmed, and
 * the second sweep trail keeps a dash phase 20 units away from its resting
 * value. Those are vestibular-adjacent visual bugs, so they must be cancelled
 * outright rather than merely clamped.
 *
 * This is a scalar CSS-contract check: read the stylesheet as text and assert
 * (a) the end frame really differs from the resting style -- i.e. the defect
 * is real -- and (b) the reduced-motion block cancels the loop with a single
 * `animation: none !important` declaration that changes no layout property.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url),
    'utf8',
);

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

function ruleBody(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const match = re.exec(CSS);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in animations.css`);
    return match[1];
}

function keyframeBody(name) {
    const at = CSS.indexOf(`@keyframes ${name}`);
    assert.ok(at !== -1, `expected @keyframes ${name}`);
    return blockBody(CSS, at);
}

function reducedMotionBlock() {
    const at = CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'animations.css must carry a prefers-reduced-motion block');
    return blockBody(CSS, at);
}

const LAYOUT_PROPS = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex)\s*:/i;

test('the defect is real: pcx-dots frozen end frame differs from its resting style', () => {
    const base = ruleBody('.pcx-dots span');
    assert.match(base, /animation:\s*pcx-dot-bounce[^;]*infinite\s*;/);
    assert.doesNotMatch(base, /\btransform\s*:|\bopacity\s*:/,
        'dots rest at scale(1)/opacity(1) because neither property is set bare');

    const keyframes = keyframeBody('pcx-dot-bounce');
    assert.match(
        keyframes,
        /0%\s*,\s*80%\s*,\s*100%\s*\{[^}]*transform:\s*scale\(0\.5\)[^}]*opacity:\s*0\.4/,
        'the loop ends (and starts) shrunken and dimmed, unlike the resting dots',
    );
});

test('the defect is real: pcx-sweep-b end dash offset differs from the base rule', () => {
    const base = ruleBody('.pcx-sweep .trail-2');
    assert.match(base, /stroke-dashoffset:\s*-50\s*;/);
    assert.match(base, /animation:\s*pcx-sweep-b[^;]*infinite\s*;/);

    const keyframes = keyframeBody('pcx-sweep-b');
    assert.match(
        keyframes,
        /100%\s*\{[^}]*stroke-dashoffset:\s*-70\s*;/,
        'the loop ends at -70 while the element rests at -50',
    );
});

test('reduced-motion cancels both spinner loops with animation: none', () => {
    const block = reducedMotionBlock();
    assert.match(block, /\.pcx-dots span\s*,/);
    assert.match(block, /\.pcx-sweep \.trail-2\s*\{/);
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
    ]) {
        assert.ok(block.includes(selector), `pre-existing reduced-motion coverage for ${selector} was lost`);
    }
});
