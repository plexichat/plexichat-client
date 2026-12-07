/**
 * Plexiscript VCS commit error state - scalar CSS/JS-text assertions only.
 *
 * The commit workbench (src/js/plexiscript/vcs-workbench.js) writes its inline
 * validation reason into a bare `<span class="ps-vcs-error" role="alert">`.
 * The class had no CSS rule anywhere in the committed tree, so the alert took
 * ordinary body text and read like normal copy instead of an error beside the
 * themed commit controls. main.css now gives it themed error ink and a compact
 * token size, and collapses the reserved line while it is empty. Scalar
 * assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/main.css'));
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/plexiscript/vcs-workbench.js');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('the VCS workbench emits the bare error state (non-vacuity)', () => {
    assert.match(js, /<span class="ps-vcs-error" id="ps-vcs-commit-error" role="alert"><\/span>/,
        'the commit editor renders a bare, alert-role error span');
    assert.match(js, /panel\.querySelector\('\.ps-vcs-error'\)/, 'the span is filled with the validation reason');
    assert.match(js, /errorEl2\.textContent = 'Nothing to commit\.'/, 'the no-op branch also writes the reason');
});

test('the legacy main entry still forwards to the active entry', () => {
    assert.match(read('../../src/css/main.css'), /@import url\('\.\/entry-main\.css'\);/);
});

test('the error state has a rule of its own', () => {
    assert.doesNotThrow(() => blockFor('.ps-vcs-error'));
    assert.match(css, /\.ps-vcs-error\s*\{/, 'the rule is scoped to the emitted class');
});

test('the error state gets themed error ink and a compact token size', () => {
    const rule = blockFor('.ps-vcs-error');
    assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(rule, /font-size:\s*var\(--text-xs\)\s*;/, 'token size matching other inline field errors');
});

test('the empty error span does not reserve a line', () => {
    const rule = blockFor('.ps-vcs-error:empty');
    assert.match(rule, /display:\s*none\s*;/, 'empty alert stays out of layout');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const sel of ['.ps-vcs-error', '.ps-vcs-error:empty']) {
        assert.doesNotMatch(blockFor(sel), noHex, `${sel} must stay theme-aware`);
    }
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--text-xs']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});
