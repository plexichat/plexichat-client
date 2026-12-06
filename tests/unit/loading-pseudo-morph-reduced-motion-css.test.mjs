/**
 * Reduced-motion resting state for the generic loading spinners that borrow
 * the PCX morph keyframes without using the `.pcx-morph` class.
 *
 * `.loading::before` (layout/main-content.css) and
 * `.interaction-button.loading::after` (features/messages.css) both loop
 * `pcx-morph-spin` + `pcx-morph-shape`. base/reset.css clamps every animation
 * to a single 0.01ms iteration under `prefers-reduced-motion: reduce`; because
 * `pcx-morph-shape` ends at `border-radius: 50%` while both pseudo-elements
 * rest as square two-tone rings (they never set `border-radius` themselves),
 * the clamp parks them permanently rounded. The existing `.pcx-morph` guard
 * does not match either selector, so they need their own entries in the
 * shared reduced-motion block.
 *
 * Scalar CSS-contract checks only: read stylesheets as text and assert the
 * end frame differs from the resting style, the keyframes are not redefined
 * by a later import, and the shared guard cancels the loops with one
 * `animation: none !important` that touches no layout property.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

const ANIMATIONS = read('src/css/utilities/animations.css');
const MAIN_CONTENT = read('src/css/layout/main-content.css');
const MESSAGES = read('src/css/features/messages.css');
const ENTRY = read('src/css/entry-main.css');

const TARGETS = [
    { source: MAIN_CONTENT, selector: '.loading::before', label: 'layout/main-content.css .loading::before' },
    { source: MESSAGES, selector: '.interaction-button.loading::after', label: 'features/messages.css .interaction-button.loading::after' },
];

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

function ruleBodyAt(source, selector) {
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
    const at = ANIMATIONS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'animations.css must carry a prefers-reduced-motion block');
    return blockBody(ANIMATIONS, at);
}

const LAYOUT_PROPS = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex)\s*:/i;

test('the defect is real: both generic spinners end rounded but rest square', () => {
    for (const target of TARGETS) {
        const base = ruleBodyAt(target.source, target.selector);
        assert.match(
            base,
            /animation:\s*pcx-morph-spin[^;]*pcx-morph-shape[^;]*infinite\s*;/,
            `${target.label} loops the morph keyframes forever`,
        );
        assert.doesNotMatch(
            base,
            /\bborder-radius\s*:/,
            `${target.label} rests square because border-radius is not set bare`,
        );
    }

    const keyframes = keyframeBody(ANIMATIONS, 'pcx-morph-shape');
    assert.match(
        keyframes,
        /100%\s*\{\s*border-radius:\s*50%\s*;?\s*\}/,
        'the loop ends at a fully rounded ring, unlike either resting spinner',
    );
    assert.equal(
        TARGETS.every((target) => !/\bborder-radius\s*:/.test(ruleBodyAt(target.source, target.selector)))
        && /100%\s*\{\s*border-radius:\s*50%/.test(keyframes),
        true,
        'scalar proof: end frame (50%) differs from resting style (unset)',
    );
});

test('the morph keyframes are not redefined by a later imported sheet', () => {
    assert.ok(
        ENTRY.indexOf("'./utilities/animations.css'") < ENTRY.indexOf("'./utilities/effects.css'"),
        'animations.css is imported before effects.css',
    );
    for (const name of ['pcx-morph-spin', 'pcx-morph-shape']) {
        const re = new RegExp(`@keyframes\\s+${name}\\b`, 'g');
        assert.equal((ANIMATIONS.match(re) || []).length, 1, `${name} declared once in animations.css`);
        assert.equal((MAIN_CONTENT.match(re) || []).length, 0, `${name} not redeclared in main-content.css`);
        assert.equal((MESSAGES.match(re) || []).length, 0, `${name} not redeclared in messages.css`);
    }
    assert.notEqual('.pcx-morph', TARGETS[0].selector, 'the existing .pcx-morph guard is a different selector');
});

test('reduced-motion cancels both generic spinner loops with animation: none', () => {
    const block = reducedMotionBlock();
    for (const target of TARGETS) {
        assert.ok(block.includes(target.selector), `reduced-motion block must include ${target.selector}`);
    }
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
        '.profile-badge[title*="Alpha"] .badge-icon',
        '.pcx-sweep .trail-2',
    ]) {
        assert.ok(block.includes(selector), `pre-existing reduced-motion coverage for ${selector} was lost`);
    }
});
