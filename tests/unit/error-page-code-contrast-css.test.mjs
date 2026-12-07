/**
 * Error fallback page code contrast -- scalar CSS-text assertions only.
 *
 * error.html is the last-resort fallback UI and paints the HTTP error code
 * with `.error-code` (src/css/utilities/helpers.css). That rule used the raw
 * `--accent` as ink. Dark themes can use the accent directly because it is
 * light on a dark surface, but the light theme keeps the same light accent
 * while the page background turns near-white, so the 8rem code lands at
 * ~1.7:1 -- far below WCAG AA's 3:1 floor for large text. `--accent-ink` is
 * the token that deepens the accent on light surfaces; the fallback code and
 * its glow must both read it. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const helpers = strip(read('../../src/css/utilities/helpers.css'));
const variables = strip(read('../../src/css/base/variables.css'));
const entryMain = read('../../src/css/entry-main.css');
const html = read('../../src/error.html');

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

test('the fallback page still renders the code element and ships the rule', () => {
    assert.match(html, /<div class="error-code" id="error-code"/, 'error.html keeps the code element');
    assert.match(entryMain, /@import '\.\/utilities\/helpers\.css';/, 'entry-main ships helpers.css to the error page');
});

test('error code ink uses the theme-aware accent ink, not the raw accent', () => {
    const rule = blockFor(helpers, '.error-code');
    assert.match(rule, /color:\s*var\(--accent-ink\s*\);/, 'text must use --accent-ink');
    assert.doesNotMatch(
        rule,
        /color:\s*var\(--accent\s*[,)]/,
        'raw --accent fails AA on the light theme background',
    );
});

test('the code glow follows the same ink token', () => {
    const rule = blockFor(helpers, '.error-code');
    assert.match(rule, /text-shadow:[^;]*var\(--accent-ink\)/, 'glow reads --accent-ink too');
});

test('accent ink is defined for dark themes and deepened for light', () => {
    assert.match(variables, /--accent-ink:\s*var\(--accent\);/, 'dark themes alias the accent');
    const light = blockFor(variables, '[data-theme="light"]');
    assert.match(
        light,
        /--accent-ink:\s*color-mix\(in oklch,\s*var\(--accent\),\s*black\s+45%\)/,
        'the light theme darkens the accent ink',
    );
});

test('the small-viewport code size stays capped', () => {
    const media = helpers.slice(helpers.indexOf('@media (width <= 640px)'));
    assert.notEqual(media, '', 'the small-viewport block exists');
    assert.match(blockFor(media, '.error-code'), /font-size:\s*5rem;/, 'mobile size preserved');
});
