/**
 * AutoMod rules table status dot: renderAutomodRules() in
 * src/js/modules/servers/parts/server-automod.js emits an empty
 * `<span class="status-dot active|inactive">` for each rule's enabled state.
 * `.status-dot` had no CSS rule anywhere in the committed cascade, so the dot
 * was a zero-size inline box and the state cue vanished, leaving only the
 * adjacent word and no shape cue.
 *
 * Assert the emitted classes are styled by token-backed themed rules and that
 * the emission is non-vacuous. Scalar CSS/JS text assertions only; no
 * happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/servers.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-automod.js', import.meta.url)),
    'utf8',
);

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = CSS.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return CSS.slice(open + 1, close);
}

test('the rules table emits a status dot for each rule state', () => {
    assert.match(JS, /<table class="settings-table" aria-label="AutoMod rules">/, 'rules table is emitted');
    assert.match(JS, /class="status-dot \$\{rule\.enabled \? 'active' : 'inactive'\}"/, 'dot is emitted with active/inactive state');
    assert.match(JS, /rule\.enabled \? 'Enabled' : 'Disabled'/, 'state label is emitted beside the dot');
});

test('the emitted status-dot class has a token-backed CSS rule', () => {
    const base = blockFor('.status-dot');
    assert.match(base, /display:\s*inline-block\s*;/, 'empty span gets a rendered box');
    assert.match(base, /width:\s*var\(--space-sm\)\s*;/, 'token-sized width, not a magic length');
    assert.match(base, /height:\s*var\(--space-sm\)\s*;/, 'token-sized height');
    assert.match(base, /margin-right:\s*var\(--space-xs\)\s*;/, 'token-backed separation from the label');
    assert.match(base, /border-radius:\s*50%\s*;/, 'circular dot');
    assert.match(base, /background:\s*var\(--text-muted\)\s*;/, 'themed fallback ink');
    assert.match(base, /vertical-align:\s*middle\s*;/, 'aligned with the adjacent text');
});

test('enabled and disabled states use themed ink and a non-colour shape cue', () => {
    const active = blockFor('.status-dot.active');
    assert.match(active, /background:\s*var\(--success\)\s*;/, 'enabled uses the themed success ink');
    const inactive = blockFor('.status-dot.inactive');
    assert.match(inactive, /background:\s*transparent\s*;/, 'disabled has no fill');
    assert.match(inactive, /border:\s*1px solid var\(--text-muted\)\s*;/, 'disabled is a hollow ring, a shape cue');
});

test('the new rules introduce no hardcoded colour and leave the login probe untouched', () => {
    for (const selector of ['.status-dot', '.status-dot.active', '.status-dot.inactive']) {
        assert.doesNotMatch(blockFor(selector), /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, `no colour literals in ${selector}`);
    }
    assert.doesNotMatch(CSS, /\.server-status-dot\s*\{/, 'login server-status-dot rule is not redefined here');
});
