/**
 * Member-list load error / retry — scalar CSS-text assertions only.
 *
 * renderMembersList() (src/js/members.js) paints the terminal load-failure
 * panel with only .empty-state .member-list-error and a .member-list-retry
 * button. Neither class had a CSS rule anywhere in the committed tree, so the
 * "Could not load members." copy inherited the generic muted empty-state ink
 * (indistinguishable from an empty roster) and the Retry action stayed centred
 * beside the copy. members.css now gives the panel themed error ink and a
 * left-aligned retry. Scalar assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/members.css'));
const variables = read('../../src/css/base/variables.css');
const membersJs = read('../../src/js/members.js');
const mainContentCss = strip(read('../../src/css/layout/main-content.css'));

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('members renderer emits the error/retry classes (non-vacuity)', () => {
    assert.match(
        membersJs,
        /class="empty-state member-list-error"[^>]*role="alert"/,
        'renderer must emit the themed error panel',
    );
    assert.match(membersJs, /class="btn btn-secondary member-list-retry"/, 'renderer must emit the retry button');
    assert.match(membersJs, /querySelector\('\.member-list-retry'\)/, 'retry handler must be wired');
    assert.match(membersJs, /Could not load members\./, 'failure copy must be present');
});

test('fixed error/retry classes have a CSS rule', () => {
    for (const name of ['member-list-error', 'member-list-error p', 'member-list-retry']) {
        assert.doesNotThrow(() => blockFor(`.${name}`), `.${name} must have a rule`);
    }
});

test('error panel uses themed error ink instead of generic muted text', () => {
    assert.match(blockFor('.member-list-error'), /color:\s*var\(--error\)\s*;/, 'themed error ink');
});

test('error copy resets UA margin and uses the themed type scale', () => {
    const rule = blockFor('.member-list-error p');
    assert.match(rule, /margin:\s*0\s*;/, 'no browser-default paragraph margin');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token font size');
    assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'token leading');
});

test('retry action aligns to the start of the stacked column', () => {
    assert.match(blockFor('.member-list-retry'), /align-self:\s*flex-start\s*;/, 'Retry stays left-aligned');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const sel of ['.member-list-error', '.member-list-error p', '.member-list-retry']) {
        assert.doesNotMatch(blockFor(sel), noHex, `${sel} must use tokens`);
    }
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--text-sm', '--leading-normal']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('shared empty-state layout remains intact', () => {
    assert.match(mainContentCss, /\.empty-state\s*\{[^}]*display:\s*flex\s*;[^}]*\}/, 'empty-state still a flex container');
    assert.match(mainContentCss, /\.empty-state\s*\{[^}]*flex-direction:\s*column\s*;[^}]*\}/, 'stacked column preserved');
    assert.match(mainContentCss, /\.empty-state p\s*\{/, 'empty-state paragraph rule preserved');
});
