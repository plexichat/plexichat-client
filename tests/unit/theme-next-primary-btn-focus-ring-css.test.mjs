/**
 * theme-next primary buttons: keyboard focus must keep the shared focus ring.
 *
 * `.btn:focus-visible` in components/buttons.css suppresses the outline and
 * relies solely on `box-shadow: var(--focus-ring)`. The Next theme's
 * `body.theme-next .btn-primary` elevation shadow wins at (0,2,1) vs (0,2,0),
 * so keyboard focus on a primary button had no indicator (WCAG 2.4.7/2.4.11).
 * A scoped :focus-visible rule restores the token-backed ring, including when
 * the focused button is also hovered.
 *
 * Static string/scalar CSS assertions only — no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const buttons = read('../../src/css/components/buttons.css');
const next = read('../../src/css/themes/next.css');
const variables = read('../../src/css/base/variables.css');

function blockAt(source, marker) {
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${marker}`);
    const open = source.indexOf('{', at);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${marker}`);
    return source.slice(open + 1, close);
}

const PRIMARY_FOCUS = '\nbody.theme-next .btn-primary:focus-visible,';

test('base .btn:focus-visible drops the outline and relies on the focus-ring token', () => {
    const body = blockAt(buttons, '\n.btn:focus-visible {');
    assert.match(body, /outline:\s*none\s*;/);
    assert.match(body, /box-shadow:\s*var\(--focus-ring\)\s*;/);
});

test('theme-next primary button paints a resting and hover elevation shadow', () => {
    assert.match(
        blockAt(next, '\nbody.theme-next .btn-primary {'),
        /box-shadow:\s*0 4px 20px rgb\(var\(--accent-rgb\), 0\.25\)\s*;/,
    );
    assert.match(
        blockAt(next, '\nbody.theme-next .btn-primary:hover:not(:disabled) {'),
        /box-shadow:\s*0 8px 28px color-mix\(/,
    );
});

test('a scoped theme-next :focus-visible rule restores the shared focus ring', () => {
    const body = blockAt(next, PRIMARY_FOCUS);
    assert.match(body, /outline:\s*none\s*;/);
    assert.match(body, /box-shadow:\s*var\(--focus-ring\)\s*;/);
    assert.doesNotMatch(body, /color-mix\(|rgba?\(|hsla?\(|#[0-9a-f]{3,8}\b/i);
});

test('the restoration also covers the higher-specificity hover state', () => {
    assert.match(
        next,
        /body\.theme-next \.btn-primary:hover:focus-visible:not\(:disabled\),?\s*\{/,
    );
});

test('the keyboard rule follows the elevation rules in the cascade', () => {
    assert.ok(
        next.indexOf(PRIMARY_FOCUS) > next.indexOf('\nbody.theme-next .btn-primary:hover:not(:disabled) {'),
        ':focus-visible must come after the elevation rules',
    );
});

test('--focus-ring is the documented >=2px double ring driven by --ring', () => {
    assert.match(
        variables,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)\s*;/,
    );
});
