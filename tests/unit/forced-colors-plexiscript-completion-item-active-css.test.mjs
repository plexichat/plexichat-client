/**
 * Windows High Contrast / `forced-colors: active` keyboard-active completion
 * row in the PlexiScript IntelliSense popup.
 *
 * `.plexiscript-completion-item.active` (built in runpanel.js, moved by the
 * ArrowUp/ArrowDown handler, inserted on mousedown) is marked only with an
 * author `--accent-soft` fill plus an inset box-shadow left bar. forced-colors
 * collapses the fill to Canvas and forces box-shadow to none, so the row the
 * arrow keys landed on becomes identical to every sibling. plexiscript.css
 * now redraws it with a system-colour outline inside a forced-colors block,
 * leaving the normal theme alone.
 *
 * Tests inspect the stylesheet and script as text only (scalar/boolean
 * assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/runpanel.js', import.meta.url),
    'utf8',
);

const selector = '.plexiscript-completion-item.active';

/** Declaration body for a standalone exact selector prelude. */
function ruleFor(source, wanted) {
    const marker = `${wanted} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue; // grouped prelude, not standalone
        const open = source.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) return source.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${wanted}`);
    }
    throw new Error(`${wanted} not found`);
}

/** Body of the forced-colors media block containing `wanted`. */
function forcedColorsBlockFor(source, wanted) {
    const marker = '@media (forced-colors: active)';
    let start = source.indexOf(marker);
    assert.notEqual(start, -1, 'expected a forced-colors media block');
    while (start !== -1) {
        const open = source.indexOf('{', start);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    const body = source.slice(open + 1, i);
                    if (body.includes(wanted)) return body;
                    break;
                }
            }
        }
        start = source.indexOf(marker, start + 1);
    }
    throw new Error(`forced-colors block covering ${wanted} not found`);
}

test('active completion row relies on author colour and a stripped shadow only', () => {
    const active = ruleFor(css, selector);
    assert.equal(/box-shadow:\s*inset 3px 0 0 var\(--accent/.test(active), true,
        'the row relies on an inset box-shadow that forced-colors strips');
    assert.equal(/(^|[^-])border(-[a-z]+)?\s*:/.test(active), false,
        'the row has no real border to survive forced-colors');
    assert.equal(/outline\s*:/.test(active), false,
        'the normal-theme row has no outline');
});

test('forced-colors redraws the active completion row with a system-colour outline', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/outline:\s*2px solid Highlight\s*;/.test(block), true,
        'Highlight keeps the active row distinct on a uniform Canvas');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the edge stays inside the row so the popup scrollport cannot clip it');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    assert.equal(
        css.indexOf('@media (forced-colors: active)', css.indexOf(`${selector} {`))
            > css.indexOf(`${selector} {`),
        true,
        'the forced-colors block must come after the base rule',
    );
    assert.equal(
        /box-shadow:\s*inset 3px 0 0 var\(--accent, #6366f1\)\s*;/.test(ruleFor(css, selector)),
        true,
        'the base rule keeps its original shape cue',
    );
});

test('the popup still moves and accepts the active completion row', () => {
    assert.equal(
        js.includes('var active = popup.querySelector(".active")'),
        true,
        'arrow keys read the current active row',
    );
    assert.equal(
        js.includes('items[next].classList.add("active")'),
        true,
        'arrow keys move the active row',
    );
    assert.equal(
        /item\.addEventListener\("mousedown"[\s\S]{0,160}insertCompletion\(prefix, s\.insert \|\| s\.label\)/.test(js),
        true,
        'the row is still accepted by pointer',
    );
});
