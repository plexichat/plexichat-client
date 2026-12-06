/**
 * theme-next form inputs: keyboard focus must use the shared --focus-ring token.
 *
 * `body.theme-next :where(...fields...):focus` declares `outline: none` at
 * (0,2,1), outranking the global :focus-visible outline in base/reset.css
 * (0,1,0), and its `color-mix(in oklch, var(--ring) 20%, transparent)` ring
 * composites to near the field surface in both themes (WCAG 2.4.7/2.4.11).
 * A scoped :focus-visible rule restores the documented double ring. The
 * composer keeps its own shell ring via the higher-specificity override.
 *
 * Static string/scalar CSS assertions only — no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const next = read('../../src/css/themes/next.css');
const variables = read('../../src/css/base/variables.css');

const FIELDS = `.form-input,
    input[type="text"],
    input[type="password"],
    input[type="email"],
    input[type="number"],
    input[type="search"],
    select,
    textarea`;

const selector = (suffix) =>
    `body.theme-next :where(\n    ${FIELDS}\n)${suffix} {`;

/** Declaration block of the exact `body.theme-next :where(FIELDS)<suffix>` rule. */
function fieldBlock(suffix) {
    const marker = selector(suffix);
    const at = next.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${marker}`);
    const open = next.indexOf('{', at);
    const close = next.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${marker}`);
    return next.slice(open + 1, close);
}

test('theme-next field :focus strips the outline (why an override is required)', () => {
    assert.match(fieldBlock(':focus'), /outline:\s*none\s*;/);
});

test('theme-next field :focus keeps its low-alpha tint for pointer focus', () => {
    assert.match(
        fieldBlock(':focus'),
        /box-shadow:\s*0 0 0 2px color-mix\(in oklch, var\(--ring\) 20%, transparent\)\s*;/,
    );
});

test('a scoped :focus-visible rule restores the shared focus-ring token', () => {
    const body = fieldBlock(':focus-visible');
    assert.match(body, /box-shadow:\s*var\(--focus-ring\)\s*;/);
    assert.doesNotMatch(body, /color-mix\(|rgba?\(|hsla?\(|#[0-9a-f]{3,8}\b/i);
});

test('the keyboard rule follows the outline-stripping :focus rule in the cascade', () => {
    assert.ok(
        next.indexOf(selector(':focus-visible')) > next.indexOf(selector(':focus')),
        ':focus-visible must come after :focus to win the specificity tie',
    );
});

test('--focus-ring is the documented >=2px double ring driven by --ring', () => {
    assert.match(
        variables,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)\s*;/,
    );
    // Light theme deepens --ring so the outer 2px edge clears 3:1 on white.
    const lightStart = variables.indexOf('[data-theme="light"]');
    assert.ok(lightStart !== -1, 'missing light theme block');
    const light = variables.slice(lightStart, variables.indexOf('\n[data-theme=', lightStart + 2));
    assert.match(light, /--ring:\s*var\(--accent-ink\)\s*;/);
});

test('the composer shell override is untouched', () => {
    assert.match(
        next,
        /body\.theme-next \.composer \.composer-input:focus\s*\{\s*[^}]*box-shadow:\s*none\s*;/,
    );
});
