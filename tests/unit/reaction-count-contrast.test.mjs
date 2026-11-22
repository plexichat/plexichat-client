/**
 * Reaction pill contrast regression.
 *
 * The viewer's own reaction chip fills with an accent tint. Its count label
 * must use the theme-aware ink token (--accent-ink), not the raw accent fill
 * colour: the accent is light enough to clear AA on a dark pill but fails it
 * on the light-theme tint, and it flips to a darkened ink in the light theme
 * specifically so small labels stay readable on light surfaces. Using the raw
 * accent there made the own-reaction count ~2.6:1 on the light-theme tint.
 *
 * This is a static CSS assertion — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');

function ruleBody(selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} rule not found`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('own-reaction count uses the theme-aware accent ink token', () => {
    const count = ruleBody('.reaction.me .reaction-count');
    assert.match(count, /color:\s*var\(--accent-ink\)\s*;/);
    assert.doesNotMatch(count, /color:\s*var\(--accent\)\s*;/);
});

test('the pill fill still uses the raw accent so variants stay distinct', () => {
    const me = ruleBody('.reaction.me');
    assert.match(me, /border-color:\s*var\(--accent\)\s*;/);
    assert.match(me, /background:\s*rgb\(var\(--accent-rgb\)/);
});
