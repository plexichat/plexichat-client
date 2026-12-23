/**
 * AutoMod rules load-error state — scalar CSS/JS-text assertions only.
 *
 * loadServerAutomod() (src/js/modules/servers/parts/server-automod.js) paints
 * a terminal rules-fetch failure as `.error.automod-rules-error` with an
 * `.automod-rules-retry` button. `.error` has no rule anywhere in the committed
 * cascade, so "Failed to load automod rules" rendered as plain body text
 * beside the honest empty state with no error cue. A scoped block in
 * servers.css now gives it themed error ink, a token-backed tint and a dashed
 * outline as a non-colour shape cue. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/servers/parts/server-automod.js');
const css = strip(read('../../src/css/features/servers.css'));
const variables = read('../../src/css/base/variables.css');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('the loader still emits the error panel and retry action (non-vacuity)', () => {
    assert.equal(
        (js.match(/class="error automod-rules-error"/g) || []).length, 1,
        'refused fetch writes the error panel',
    );
    assert.match(js, /class="error automod-rules-error"[^>]*role="alert"/, 'panel is an assertive alert');
    assert.match(js, /<p>Failed to load automod rules<\/p>/, 'honest failure copy');
    assert.match(js, /class="btn btn-secondary automod-rules-retry"/, 'retry action is present');
    assert.match(js, /\.automod-rules-retry'\)\?\.addEventListener\('click'/, 'retry re-issues the request');
    assert.match(js, /showElementLoading\(rulesList, 'Loading rules\.\.\.'\)/, 'loading state stays distinct');
    assert.match(js, /<div class="empty-state" role="status" aria-live="polite"><p>No automod rules defined yet\.<\/p>/, 'empty state stays distinct');
});

test('the automod rules error state has CSS rules of its own', () => {
    assert.doesNotThrow(() => blockFor(css, '.automod-rules-error'), 'panel has a scoped rule');
    assert.doesNotThrow(() => blockFor(css, '.automod-rules-error p'), 'copy has a scoped rule');
    assert.doesNotThrow(() => blockFor(css, '.automod-rules-retry'), 'retry has a scoped rule');
});

test('the error panel gets themed error ink and a non-colour shape cue', () => {
    const rule = blockFor(css, '.automod-rules-error');
    assert.match(rule, /display:\s*flex\s*;/, 'panel is a flex container');
    assert.match(rule, /flex-direction:\s*column\s*;/, 'copy and action stack, not collide');
    assert.match(rule, /gap:\s*var\(--space-sm\)\s*;/, 'vertical spacing via token');
    assert.match(rule, /padding:\s*var\(--space-md\)\s*;/, 'token padding');
    assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(rule, /border:\s*1px dashed color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed dashed error border');
    assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
    assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
});

test('error copy resets UA margin and uses token type', () => {
    const rule = blockFor(css, '.automod-rules-error p');
    assert.match(rule, /margin:\s*0\s*;/, 'no browser-default paragraph margin');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token font size');
    assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'token leading');
});

test('retry action aligns to the start of the stacked column', () => {
    assert.match(blockFor(css, '.automod-rules-retry'), /align-self:\s*flex-start\s*;/, 'Retry stays left-aligned');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const sel of ['.automod-rules-error', '.automod-rules-error p', '.automod-rules-retry']) {
        assert.doesNotMatch(blockFor(css, sel), noHex, `${sel} must stay theme-aware`);
    }
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--radius', '--space-sm', '--space-md', '--text-sm', '--leading-normal']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('no global bare .error visual rule was introduced', () => {
    const errRules = (css.match(/^[ \t]*\.error[ \t]*\{/gm) || []).map((s) => s.trim());
    assert.deepEqual(errRules, [], 'only the scoped .automod-rules-error rule exists; no global .error rule');
});
