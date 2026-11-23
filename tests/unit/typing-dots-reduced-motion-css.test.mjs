/**
 * Reduced-motion resting state for the typing-indicator dots.
 *
 * base/reset.css clamps every animation to a single 0.01ms iteration under
 * `prefers-reduced-motion: reduce`. `typingBounce` ends (and, via
 * `animation-fill-mode: both`, rests) at scale(0.6)/opacity(0.5) while the
 * `.typing-dots span` elements are otherwise unpainted at scale(1)/opacity(1).
 * Clamping them therefore parks the dots permanently shrunken and dimmed --
 * the same resting-pose bug the PCX spinner loops had. Cancel the loop so the
 * dots drop back onto their un-animated style without changing layout.
 *
 * Scalar CSS-contract checks only: read the stylesheets and the renderer as
 * text, assert (a) the defect is real, (b) the element is emitted by client
 * JS, and (c) the reduced-motion block cancels the loop with a single
 * `animation: none !important` declaration that touches no layout property.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ANIMATIONS_CSS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url),
    'utf8',
);
const MESSAGES_CSS = fs.readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const MESSAGE_UI_JS = fs.readFileSync(
    new URL('../../src/js/modules/messages/message-ui.js', import.meta.url),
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

function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const match = re.exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule`);
    return match[1];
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

const LAYOUT_PROPS = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex)\s*:/i;

test('the element is rendered by client JS', () => {
    assert.match(
        MESSAGE_UI_JS,
        /class="typing-dots"><span><\/span><span><\/span><span><\/span><\/div>/,
        'the typing renderer must emit the animated .typing-dots spans',
    );
});

test('the defect is real: typingBounce ends unlike the dots resting style', () => {
    const base = ruleBody(MESSAGES_CSS, '.typing-dots span');
    assert.match(base, /animation:\s*typingBounce[^;]*infinite[^;]*both\s*;/);
    assert.doesNotMatch(base, /\btransform\s*:|\bopacity\s*:/,
        'the spans rest at scale(1)/opacity(1) because neither property is set bare');

    const keyframes = keyframeBody(MESSAGES_CSS, 'typingBounce');
    assert.match(
        keyframes,
        /0%\s*,\s*80%\s*,\s*100%\s*\{[^}]*transform:\s*scale\(0\.6\)[^}]*opacity:\s*0\.5/,
        'the loop ends (and starts) shrunken and dimmed, unlike the resting dots',
    );
});

test('reduced-motion cancels the typing-dots loop with animation: none', () => {
    const block = reducedMotionBlock();
    assert.match(block, /\.typing-dots span\s*[,{]/);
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
        '.pcx-sweep .trail-2',
    ]) {
        assert.ok(block.includes(selector), `pre-existing reduced-motion coverage for ${selector} was lost`);
    }
});
