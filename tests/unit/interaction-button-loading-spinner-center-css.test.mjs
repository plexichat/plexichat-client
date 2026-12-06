/**
 * Chat interaction-button loading spinner: scalar CSS-text contract only.
 *
 * `.interaction-button.loading::after` is an absolutely positioned spinner
 * in an `inline-flex` button whose label is hidden with `color: transparent`
 * but still occupies layout. With no offsets, an abspos child of a flex
 * container takes its static position as if it were the sole flex item
 * (main-start), so the spinner hugs one edge of the button instead of sitting
 * centred. Centring cannot use `transform: translate(-50%, -50%)` because
 * `pcx-morph-spin` animates `transform: rotate(...)` and would overwrite it
 * on every frame; `inset: 0; margin: auto` centres the fixed-size box
 * without touching `transform`.
 *
 * No happy-dom DOM deep-diff: the stylesheet is read as plain text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);

/** Declaration body of the exact `selector { ... }` rule (brace-balanced). */
function ruleFor(selector) {
    const marker = selector + ' {';
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error('unbalanced block for ' + selector);
    }
    throw new Error(selector + ' not found in messages.css');
}

test('the loading spinner is an out-of-flow fixed-size pseudo-element', () => {
    const host = ruleFor('.interaction-button.loading');
    assert.match(host, /position:\s*relative\s*;/);
    assert.match(host, /color:\s*transparent\s*;/);

    const spinner = ruleFor('.interaction-button.loading::after');
    assert.match(spinner, /position:\s*absolute\s*;/, 'spinner is taken out of flex flow');
    assert.match(spinner, /width:\s*14px\s*;/);
    assert.match(spinner, /height:\s*14px\s*;/);
});

test('the spinner is centred without relying on the animated transform', () => {
    const spinner = ruleFor('.interaction-button.loading::after');
    assert.match(spinner, /\binset:\s*0\s*;/, 'inset: 0 supplies all four offsets');
    assert.match(spinner, /\bmargin:\s*auto\s*;/, 'auto margins centre the fixed-size box');
    assert.doesNotMatch(
        spinner,
        /\btransform\s*:/,
        'a translate() would be overwritten by the spin keyframes',
    );
});

test('the morph spin animation is preserved and no magic colour is added', () => {
    const spinner = ruleFor('.interaction-button.loading::after');
    assert.match(
        spinner,
        /animation:\s*pcx-morph-spin[^;]*pcx-morph-shape[^;]*infinite\s*;/,
        'the spinner must keep its spin + shape loops',
    );
    assert.equal(
        /#(?:[0-9a-f]{3,8})\b|oklch\(/i.test(spinner),
        false,
        'the centring fix must not introduce a colour literal',
    );
});
