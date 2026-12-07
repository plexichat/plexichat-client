/**
 * Channel-list error / retry panel - scalar CSS-text assertions only.
 *
 * renderChannelList() (src/js/modules/servers/parts/server-list.js and
 * src/js/modules/servers/channels.js) paints the load-failure panel with only
 * .channel-list-empty .channel-list-error and a .channel-list-retry button.
 * None of those classes had a CSS rule anywhere in the committed tree, so the
 * "Could not load channels." copy and its Retry action rendered as bare UA
 * text/controls in the themed channel sidebar. sidebar.css now lays them out
 * as a token-spaced column with themed error ink. Scalar assertions only --
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/layout/sidebar.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');
const serverListJs = read('../../src/js/modules/servers/parts/server-list.js');
const channelsJs = read('../../src/js/modules/servers/channels.js');

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

const EMITTED = ['channel-list-empty', 'channel-list-error', 'channel-list-retry'];

test('both channel renderers emit the error/retry classes (non-vacuity)', () => {
    for (const [name, src] of [['server-list.js', serverListJs], ['channels.js', channelsJs]]) {
        assert.match(
            src,
            /class="channel-list-empty channel-list-error"[^>]*role="alert"/,
            `${name} must emit the themed error panel`,
        );
        assert.match(src, /class="btn btn-secondary channel-list-retry"/, `${name} must emit the retry button`);
    }
    for (const name of EMITTED) {
        assert.ok(
            serverListJs.includes(name) && channelsJs.includes(name),
            `${name} must be emitted by both renderers`,
        );
    }
});

test('fixed error/retry classes have a CSS rule', () => {
    for (const name of ['channel-list-error', 'channel-list-retry']) {
        assert.doesNotThrow(() => blockFor(`.${name}`), `.${name} must have a rule`);
    }
    assert.doesNotThrow(() => blockFor('.channel-list-error p'), 'error copy must have a rule');
});

test('error panel stacks copy above retry with token spacing and error ink', () => {
    const rule = blockFor('.channel-list-error');
    assert.match(rule, /display:\s*flex\s*;/, 'panel is a flex container');
    assert.match(rule, /flex-direction:\s*column\s*;/, 'copy and action stack, not collide on one row');
    assert.match(rule, /gap:\s*var\(--space-sm\)\s*;/, 'vertical spacing via token');
    assert.match(rule, /padding:\s*var\(--space-md\)\s+var\(--space-sm\)\s*;/, 'token padding in the narrow rail');
    assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink');
});

test('error copy resets UA margin and uses the themed type scale', () => {
    const rule = blockFor('.channel-list-error p');
    assert.match(rule, /margin:\s*0\s*;/, 'no browser-default paragraph margin');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token font size');
    assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'token leading');
});

test('retry action aligns to the start of the stacked column', () => {
    assert.match(blockFor('.channel-list-retry'), /align-self:\s*flex-start\s*;/, 'Retry stays left-aligned');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const sel of ['.channel-list-error', '.channel-list-error p', '.channel-list-retry']) {
        assert.doesNotMatch(blockFor(sel), noHex, `${sel} must use tokens`);
    }
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--space-sm', '--space-md', '--text-sm', '--leading-normal', '--error']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('existing channel-category styling remains intact', () => {
    assert.match(blockFor('.channel-category'), /display:\s*flex\s*;/, 'category header still a flex row');
    assert.match(blockFor('.channel-category > span'), /text-overflow:\s*ellipsis\s*;/, 'long names truncate');
});
