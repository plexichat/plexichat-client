/**
 * Inactive invite row state - scalar CSS-text assertions only.
 *
 * renderInvites() / the revoke handler in
 * src/js/modules/servers/parts/server-settings-data.js tag revoked, expired or exhausted
 * invites with `.is-inactive` on the `.invite-item` row. The committed cascade
 * styled `.invite-item` and the `.invite-state.is-revoked` / `.is-expired`
 * chips, but had no rule for `.is-inactive`, so the row itself kept full
 * active-strength ink and surface. channels.css now gives it a token-backed
 * quiet surface and a dashed outline as a non-colour shape cue. No happy-dom
 * DOM deep-diff -- this reads CSS/JS text and asserts strings/scalars only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/channels.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');
const invitesJs = read('../../src/js/modules/servers/parts/server-settings-data.js');

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('invite renderer emits the is-inactive state (non-vacuity)', () => {
    assert.match(
        invitesJs,
        /class="invite-item \$\{isRevoked \|\| isExpired \|\| isExhausted \? 'is-inactive' : ''\}"/,
        'renderInvites must tag revoked/expired/exhausted rows with is-inactive',
    );
    assert.match(
        invitesJs,
        /inviteItem\.classList\.add\('is-inactive'\)/,
        'the revoke handler must tag the row with is-inactive',
    );
});

test('.invite-item.is-inactive has a CSS rule', () => {
    assert.doesNotThrow(() => blockFor('.invite-item.is-inactive'));
});

test('inactive row gets a token-backed quiet surface and dashed shape cue', () => {
    const rule = blockFor('.invite-item.is-inactive');
    assert.match(rule, /background:\s*var\(--bg-tertiary\)\s*;/);
    assert.match(rule, /border:\s*1px dashed var\(--border\)\s*;/);
});

test('fix uses only design tokens (no hard-coded colours)', () => {
    assert.doesNotMatch(
        blockFor('.invite-item.is-inactive'),
        /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/,
    );
});

test('referenced tokens exist in the design system', () => {
    assert.match(variables, /--bg-tertiary:/);
    assert.match(variables, /--border:/);
});

test('base invite row and status chip styling remain intact', () => {
    assert.match(blockFor('.invite-item'), /background:\s*var\(--bg-secondary\)\s*;/);
    assert.doesNotThrow(() => blockFor('.invite-state.is-revoked'));
    assert.doesNotThrow(() => blockFor('.invite-state.is-expired'));
    assert.doesNotThrow(() => blockFor('.invite-state.is-exhausted'));
});
