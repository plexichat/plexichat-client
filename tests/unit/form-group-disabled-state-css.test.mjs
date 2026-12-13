/**
 * `.form-group` disabled-control state — regression for components/inputs.css.
 *
 * A disabled form-group input/textarea/select (the channel-type <select> in
 * Edit Channel is disabled in channels.js; the server-address field is
 * disabled while a reachability check runs) carried the exact same author
 * background, ink, border and cursor as its enabled state in normal themes.
 * The only disabled mapping was the forced-colors GrayText rule in reset.css,
 * so outside forced-colors nothing told the user the field was inert — unlike
 * .btn:disabled, the toggle switch and the range slider, which all mute and
 * mark their disabled state. Mirror those siblings: token-backed muted
 * surface/ink, a not-allowed cursor, and a dashed outline inside the box as a
 * non-colour cue, with no geometry change. Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const variables = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

function ruleBody(selectorPattern) {
    const match = selectorPattern.exec(css);
    assert.ok(match, `rule not found: ${selectorPattern}`);
    return match[1];
}

const disabledRule = ruleBody(
    /\.form-group input:disabled,\s*\.form-group textarea:disabled,\s*\.form-group select:disabled\s*\{([^}]*)\}/,
);
// Enabled base rule (the comma-list rule ending in `.form-group select {`).
const baseRule = ruleBody(/\.form-group input,\s*\.form-group textarea,\s*\.form-group select\s*\{([^}]*)\}/);

test('disabled form-group controls have a token-backed muted state', () => {
    assert.match(disabledRule, /background:\s*var\(--bg-tertiary\)\s*;/,
        'disabled surface uses the read-only surface token');
    assert.match(disabledRule, /color:\s*var\(--text-secondary\)\s*;/,
        'disabled ink uses the read-only ink token');
    assert.match(disabledRule, /cursor:\s*not-allowed\s*;/,
        'disabled control drops the pointer/text affordance');
    for (const token of ['--bg-tertiary', '--text-secondary', '--border-strong']) {
        assert.ok(variables.includes(`${token}:`), `${token} is an existing theme token`);
    }
});

test('disabled state is perceivable without colour (dashed outline cue)', () => {
    assert.match(disabledRule, /outline:\s*1px dashed var\(--border-strong\)\s*;/,
        'dashed outline is the non-colour cue, as on .btn:disabled');
    assert.match(disabledRule, /outline-offset:\s*-1px\s*;/,
        'cue is drawn inside the box so layout is unchanged');
});

test('disabled styling uses tokens only and changes no geometry', () => {
    assert.doesNotMatch(disabledRule, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'no hard-coded colour literals');
    assert.doesNotMatch(disabledRule, /\b(?:width|height|min-width|min-height|padding|margin|border|border-radius|font-size)\s*:/,
        'no geometry-changing declarations');
});

test('the cue is scoped to :disabled; the enabled base rule is untouched', () => {
    assert.doesNotMatch(baseRule, /dashed|not-allowed/,
        'enabled form controls keep their solid border and cursor');
    assert.match(baseRule, /border:\s*1px solid var\(--text-muted\)\s*;/,
        'enabled 3:1 boundary token is unchanged');
});
