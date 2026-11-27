/**
 * Applications list load-error state — scalar CSS/JS-text assertions only.
 *
 * loadApplications() (src/js/settings/applications/index.js) painted both
 * async getMyApplications() failure branches with a bare `.error` div — a
 * class with no CSS rule of its own (only `.error-message` and
 * `.roles-list .error` are styled) — so a refused fetch rendered as plain
 * body text, visually identical to normal content, with no error cue beside
 * the themed loading placeholder and the empty-state panel. A scoped
 * `#applications-list .error` rule now gives that state themed error ink, a
 * quiet token-backed tint and a dashed outline as a non-colour shape cue.
 * No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/settings/applications/index.js');
const css = strip(read('../../src/css/features/messages.css'));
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

test('both async failure branches still render the bare .error state', () => {
    const tags = js.match(/<div class="error"[^>]*>Failed to load applications/g) || [];
    assert.equal(tags.length, 2, 'result.error branch and caught-throw branch both write inline error copy');
    for (const tag of tags) {
        assert.match(tag, /role="alert"/, 'inline error stays an assertive alert region');
    }
    assert.match(js, /renderInlineLoading\('Loading applications\.\.\.'\)/, 'loading state stays distinct');
    assert.match(js, /<div class="empty-state"><p>No applications yet/, 'empty state stays distinct');
});

test('the applications error state has a scoped CSS rule of its own', () => {
    assert.match(css, /#applications-list \.error\s*\{/, 'scoped to the applications list error state');
    assert.doesNotThrow(() => blockFor(css, '#applications-list .error'));
});

test('the error state gets themed error ink and a non-colour shape cue', () => {
    const rule = blockFor(css, '#applications-list .error');
    assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink on the message');
    assert.match(rule, /border:\s*1px dashed color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed dashed error border');
    assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
    assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
    assert.match(rule, /padding:\s*var\(--space-sm\)\s+var\(--space-md\)\s*;/, 'token padding');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(blockFor(css, '#applications-list .error'), noHex, 'rule must stay theme-aware');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--radius', '--space-sm', '--space-md']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('no global bare .error visual rule was introduced', () => {
    const errRules = (css.match(/[^\n]*\.error\s*\{/g) || []).map((s) => s.trim());
    assert.deepEqual(errRules, ['#applications-list .error {'],
        'the only .error rule is the scoped one; no global bare .error rule exists');
});
