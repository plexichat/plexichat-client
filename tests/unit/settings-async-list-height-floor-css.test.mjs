/**
 * Settings async list hosts: reserve a height floor while the spinner paints.
 *
 * settings.html marks block-level async list hosts with data-loading-label.
 * bootstrap.js paintLoadingPlaceholders() paints renderInlineLoading() into
 * each of them -- a single inline line (~20px tall) -- while the fetch is in
 * flight. The settled host is a stack of session/passkey/application cards
 * (one full row is already ~80px), so every fetch pushed the controls below
 * (Revoke All Other Sessions, New Application, #passkey-actions) and the next
 * settings section down by tens of pixels. A token-backed min-height on the
 * hosts keeps the page geometry stable across the loading -> content swap.
 *
 * Scalar CSS/JS text assertions only -- no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const bootstrap = readFileSync(new URL('../../src/js/settings/bootstrap.js', import.meta.url), 'utf8');

/** Return the declaration body of the first exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in settings.css`);
    return match[2];
}

const FLOOR_SELECTOR = '.passkey-list, .sessions-list, .applications-list';

test('async settings list hosts declare a token-backed height floor', () => {
    const body = ruleBody(css, FLOOR_SELECTOR);
    assert.match(
        body,
        /min-height:\s*calc\(var\(--space-2xl\)\s*\*\s*2\)\s*;/,
        'the reserved floor must come from the spacing scale, not a guessed pixel literal',
    );
    assert.doesNotMatch(body, /min-height:\s*\d+px\s*;/, 'no hardcoded pixel height');
});

test('the floor is scoped to block hosts, not every data-loading-label', () => {
    const body = ruleBody(css, FLOOR_SELECTOR);
    assert.doesNotMatch(body, /data-loading-label/, 'inline label spans must not inherit a block-height floor');
    // settings.html also marks inline spans with data-loading-label; a broad
    // `[data-loading-label] { min-height }` would turn those into 96px blocks.
    assert.doesNotMatch(css, /\[data-loading-label\][^{]*\{[^}]*min-height:/);
});

test('the cause is real: the placeholder is a one-line inline spinner', () => {
    assert.match(bootstrap, /querySelectorAll\(\s*'\[data-loading-label\]'\s*\)/);
    assert.match(bootstrap, /renderInlineLoading\(/);
});
