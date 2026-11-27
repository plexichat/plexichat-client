/**
 * Push settings devices-list load-error state — scalar CSS/JS-text assertions.
 *
 * Both failure branches in showPushSettingsModal() (src/js/features/push.js)
 * painted a refused listPushTokens() fetch into `#push-devices-list` with the
 * exact same `<p class="settings-description">` used by the honest "No devices
 * registered." empty state: no colour, shape, ink or spacing cue marked the
 * failure. Both branches now carry `.push-devices-load-error`, and a single
 * scoped rule gives that state themed error ink, a token-backed tint and a
 * dashed outline. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/settings.css'));
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/features/push.js');
const SELECTOR = '#push-devices-list .push-devices-load-error';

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

test('both push-device failure branches render the tagged error state', () => {
    const hits = js.match(/<p class="settings-description push-devices-load-error">Error loading devices\.<\/p>/g) || [];
    assert.equal(hits.length, 2, 'refused-list and caught-throw branches both tag the error copy');
    assert.match(js, /<p class="settings-description">No devices registered\.<\/p>/, 'honest empty state stays distinct');
    assert.doesNotMatch(js, /<p class="settings-description">Error loading devices\.<\/p>/, 'no untagged error copy remains');
    assert.match(js, /renderLoadingBlock\('Loading devices\.\.\.\)/, 'in-flight block stays distinct');
});

test('the load-error state has a scoped CSS rule of its own', () => {
    assert.match(css, /#push-devices-list \.push-devices-load-error\s*\{/, 'scoped to the push devices list');
    assert.doesNotThrow(() => blockFor(css, SELECTOR));
});

test('the error state gets themed error ink and a non-colour shape cue', () => {
    const rule = blockFor(css, SELECTOR);
    assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(rule, /border:\s*1px dashed color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed dashed error border');
    assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
    assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
    assert.match(rule, /padding:\s*var\(--space-sm\)\s+var\(--space-md\)\s*;/, 'token padding');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token font size');
    assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'token line height');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(blockFor(css, SELECTOR), noHex, 'rule must stay theme-aware');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--radius', '--space-sm', '--space-md', '--text-sm', '--leading-normal']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('no global bare .push-devices-load-error visual rule was introduced', () => {
    const occurrences = css.match(/\.push-devices-load-error\b/g) || [];
    assert.equal(occurrences.length, 1, 'only the scoped rule references the error class');
});
