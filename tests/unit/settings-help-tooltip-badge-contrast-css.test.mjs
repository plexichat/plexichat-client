/**
 * Settings help-tooltip badge contrast guard.
 *
 * `.setting-tooltip` is the 18px, keyboard-focusable "?" control in the Voice
 * settings card. It painted white ink on `var(--muted, #9ca3af)`, but `--muted`
 * is not declared in any theme, so the fallback fixed grey was used in all
 * nine themes: white-on-#9ca3af is ~2.54:1, below WCAG AA 4.5:1 for the tiny
 * glyph. The badge now pairs the themed `--text-muted` fill with `--bg-primary`
 * ink (~7.7:1 dark, ~5.1:1 light). The floating `::after` bubble is untouched.
 *
 * Scalar CSS/markup/token assertions only -- no happy-dom DOM construction or
 * deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const HTML_URL = new URL('../../src/settings.html', import.meta.url);
const VARS_URL = new URL('../../src/css/base/variables.css', import.meta.url);

const css = readFileSync(CSS_URL, 'utf8');
const html = readFileSync(HTML_URL, 'utf8');
const vars = readFileSync(VARS_URL, 'utf8');

/** Brace-balanced declaration body of an exact selector prelude. */
function ruleBody(source, selector) {
    const i = source.indexOf(selector + ' {');
    assert.notEqual(i, -1, `missing rule for ${selector}`);
    const open = source.indexOf('{', i);
    let depth = 0;
    for (let j = open; j < source.length; j += 1) {
        if (source[j] === '{') depth += 1;
        else if (source[j] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, j);
        }
    }
    assert.fail(`unbalanced block for ${selector}`);
}

const badge = ruleBody(css, '.setting-tooltip');

test('help badge uses themed fill and page ink instead of a fixed grey/white pair', () => {
    assert.match(badge, /background:\s*var\(--text-muted\)\s*;/,
        'badge fill must follow the theme-muted token');
    assert.match(badge, /color:\s*var\(--bg-primary\)\s*;/,
        'badge glyph must use theme-aware page ink for AA on the muted fill');
    assert.doesNotMatch(badge, /--muted\b/,
        '--muted is never defined, so it silently fell back to a fixed grey');
    assert.doesNotMatch(badge, /#9ca3af/,
        'the fixed grey fails AA with white ink');
    assert.doesNotMatch(badge, /color:\s*#fff\s*;/,
        'constant white ink fails AA on the light-theme grey fill');
});

test('geometry and the floating bubble stay byte-identical', () => {
    for (const decl of [
        'display: inline-block;',
        'width: 18px;',
        'height: 18px;',
        'border-radius: 50%;',
        'text-align: center;',
        'line-height: 18px;',
        'font-size: var(--text-2xs);',
        'cursor: help;',
        'position: relative;',
    ]) {
        assert.ok(badge.includes(decl), `badge geometry changed: ${decl}`);
    }
    const bubble = ruleBody(css, '.setting-tooltip:hover::after,\n.setting-tooltip:focus-visible::after');
    assert.match(bubble, /background:\s*#1f2937\s*;/, 'bubble fill untouched');
    assert.match(bubble, /color:\s*#f9fafb\s*;/, 'bubble ink untouched');
});

test('both contrast tokens are declared in base and light themes', () => {
    const lightAt = vars.indexOf('[data-theme="light"]');
    assert.notEqual(lightAt, -1, 'light theme block missing');
    const darkAndBase = vars.slice(0, lightAt);
    const light = vars.slice(lightAt, vars.indexOf('}', lightAt));
    for (const block of [darkAndBase, light]) {
        assert.match(block, /--text-muted:/, 'fill token must exist in this theme');
        assert.match(block, /--bg-primary:/, 'ink token must exist in this theme');
    }
});

test('the badge is a real interactive control in Voice settings', () => {
    const voice = html.indexOf('<section id="voice-section"');
    assert.notEqual(voice, -1, 'voice settings section missing');
    const end = html.indexOf('</section>', voice);
    const markup = html.slice(voice, end);
    assert.match(markup, /<p\s+class="setting-tooltip"\s+tabindex="0"/,
        'tooltip badge is keyboard-focusable');
    assert.match(markup, /title="[^"]{40,}"/, 'badge carries long guidance copy');
});
