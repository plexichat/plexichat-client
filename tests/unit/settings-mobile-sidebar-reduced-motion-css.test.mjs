/**
 * Reduced-motion coverage for the one-shot mobile settings sidebar slide-in.
 *
 * `responsive.css` gives `.settings-sidebar` a 250ms `transform` tween when the
 * hamburger opens/closes it on small screens. That is non-essential motion on a
 * functional surface, so reduced-motion users must get the open/closed end
 * state without the travel. This guard checks the stylesheet as text (scalar
 * facts only) and requires a selector-scoped `transition-duration: 0.01ms
 * !important` override that leaves normal-motion users untouched.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);
const SELECTOR = 'body.settings-page.mobile-layout .settings-sidebar';
const MEDIA = '@media (width <= 1024px)';
const REDUCED = '@media (prefers-reduced-motion: reduce)';

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
const clean = stripComments(CSS);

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

/** Body of an exact `selector { ... }` rule inside `source`. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    return match ? match[1] : null;
}

/** Largest time in a transition shorthand, in milliseconds. */
function maxDurationMs(value) {
    const times = [...value.matchAll(/(\d+(?:\.\d+)?)\s*(ms|s)\b/g)]
        .map((match) => Number(match[1]) * (match[2] === 'ms' ? 1 : 1000));
    return times.length ? Math.max(...times) : 0;
}

function reducedBlocks() {
    const blocks = [];
    let from = 0;
    while (true) {
        const at = clean.indexOf(REDUCED, from);
        if (at === -1) break;
        blocks.push(blockBody(clean, at));
        from = at + REDUCED.length;
    }
    return blocks;
}

const baseBody = ruleBody(clean, SELECTOR);
const openBody = ruleBody(clean, `${SELECTOR}.open`);
const guardBodies = reducedBlocks()
    .map((block) => ruleBody(block, SELECTOR))
    .filter(Boolean);

test('the mobile settings sidebar is a real one-shot slide-in over 200ms', () => {
    assert.ok(baseBody, `expected an exact \`${SELECTOR} { ... }\` rule`);
    assert.ok(openBody, 'expected the .open end state');

    const transition = /transition\s*:\s*([^;]+);/i.exec(baseBody);
    assert.ok(transition, 'the sidebar has no transition');
    assert.match(transition[1], /\btransform\b/i, 'the travel must be a compositor transform');
    assert.ok(maxDurationMs(transition[1]) > 200, 'the slide-in lasts longer than 200ms');

    assert.match(baseBody, /translateX\(-100%\)/, 'closed state is off-canvas');
    assert.match(openBody, /translateX\(0\)/, 'open state is on-canvas');
});

test('the slide-in lives in the small-screen media query', () => {
    const at = clean.indexOf(MEDIA);
    assert.notEqual(at, -1, 'expected the small-screen layout block');
    assert.ok(clean.indexOf(SELECTOR) > at, 'the sidebar rule must be inside the small-screen block');
});

test('reduced motion collapses the sidebar slide-in to an instant state change', () => {
    assert.equal(
        guardBodies.length,
        1,
        'exactly one prefers-reduced-motion rule must target the sidebar selector',
    );
    assert.match(
        guardBodies[0],
        /transition-duration\s*:\s*0\.01ms\s*!important\s*;/i,
        'the guard must clamp the transition duration',
    );
});

test('the guard is motion-only and leaves normal-motion users unchanged', () => {
    const guard = guardBodies[0] || '';
    assert.doesNotMatch(
        guard,
        /\b(?:width|height|min-width|max-width|margin|padding|top|left|right|bottom|inset|display|position|transform|opacity)\s*:/i,
        'the override must not set layout or visual end-state properties',
    );
    assert.match(baseBody || '', /transition\s*:\s*transform\s+0\.25s\s+ease\s*;/i,
        'normal-motion users keep the original 0.25s transform tween');
    assert.match(baseBody || '', /translateX\(-100%\)/, 'normal-motion closed state is unchanged');
});
