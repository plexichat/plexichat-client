/**
 * Passkeys list load-error state — scalar CSS/JS-text assertions only.
 *
 * loadPasskeys() in both src/js/settings/security/passkeys.js and the mirrored
 * src/js/modules/settings/settings-sessions.js painted the refused-fetch and
 * thrown-request branches into `<p class="text-danger">Failed to load
 * passkeys.</p>`. `.text-danger` had no CSS rule anywhere in the committed
 * cascade, so a failed load read as ordinary body text beside the honest
 * "No passkeys registered yet" empty state — no visual error cue. A scoped
 * `#passkey-list .text-danger` rule now gives the state themed error ink, a
 * quiet token-backed tint and a dashed outline as a non-colour shape cue.
 * No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/settings.css'));
const variables = read('../../src/css/base/variables.css');
const jsA = read('../../src/js/settings/security/passkeys.js');
const jsB = read('../../src/js/modules/settings/settings-sessions.js');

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

test('both passkeys loaders still render the .text-danger failure state', () => {
    for (const [name, js] of [['passkeys.js', jsA], ['settings-sessions.js', jsB]]) {
        const hits = js.match(/renderPasskeyLoadError\(passkeyList\);/g) || [];
        assert.equal(hits.length, 2, `${name}: refused-load and caught-throw branches both render the error state`);
        assert.match(js, /<p class="text-danger">Failed to load passkeys\.<\/p>/, `${name}: failure copy is preserved`);
        assert.match(js, /<p class="text-muted">No passkeys registered yet\.<\/p>/, `${name}: honest empty state stays distinct`);
        assert.match(js, /<p class="text-muted">Passkeys are not supported in this browser\.<\/p>/, `${name}: unsupported state stays distinct`);
    }
});

test('the passkeys error state has a scoped CSS rule of its own', () => {
    assert.match(css, /#passkey-list \.text-danger\s*\{/, 'scoped to the passkey list error state');
    assert.doesNotThrow(() => blockFor(css, '#passkey-list .text-danger'));
});

test('the error state gets themed error ink and a non-colour shape cue', () => {
    const rule = blockFor(css, '#passkey-list .text-danger');
    assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink on the message');
    assert.match(rule, /border:\s*1px dashed color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed dashed error border');
    assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
    assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
    assert.match(rule, /padding:\s*var\(--space-sm\)\s+var\(--space-md\)\s*;/, 'token padding');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token font size');
    assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'token line height');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(blockFor(css, '#passkey-list .text-danger'), noHex, 'rule must stay theme-aware');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--radius', '--space-sm', '--space-md', '--text-sm', '--leading-normal']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('no global bare .text-danger visual rule was introduced', () => {
    const occurrences = css.match(/\.text-danger\b/g) || [];
    assert.equal(occurrences.length, 1, 'only the scoped rule references .text-danger; no global rule');
});
