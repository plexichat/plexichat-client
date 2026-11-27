/**
 * Success button variant: `.btn-success` is emitted by three markup paths —
 * the Join-request notification Approve action (src/js/join.js), the
 * "Already Joined" server-invite embed action (message-parser.js) and the
 * bot-request Approve action (server-extras.js) — but had no rule anywhere in
 * the committed cascade. Without a variant it fell back to the UA default
 * button face beside a fully themed `.btn-danger` counterpart, so a positive
 * confirmation read as a neutral system button. Assert the token-backed
 * success fill/ink and a hover affordance, plus emission non-vacuity.
 *
 * Scalar CSS/JS text assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/buttons.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const EMITTERS = [
    'src/js/join.js',
    'src/js/modules/messages/message-parser.js',
    'src/js/modules/servers/parts/server-extras.js',
].map((p) => ({
    path: p,
    text: fs.readFileSync(fileURLToPath(new URL('../../' + p, import.meta.url)), 'utf8'),
}));

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
    const start = CSS.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return CSS.slice(open + 1, close);
}

test('the success variant is emitted by three distinct markup paths', () => {
    for (const { path, text } of EMITTERS) {
        assert.match(text, /btn-success/, `${path} must emit the success button variant`);
    }
    assert.match(CSS, /\.btn-success\s*\{/, 'the emitted class must have a CSS rule');
});

test('success button uses theme-aware tokens for fill and ink', () => {
    const rule = blockStartingWith('.btn-success');
    assert.match(rule, /background:\s*var\(--color-success\)\s*;/, 'token-backed success fill');
    assert.match(rule, /color:\s*var\(--bg-primary\)\s*;/, 'theme-aware page ink on the fill');
});

test('success button has a themed hover affordance and no colour literals', () => {
    const hover = blockStartingWith('.btn-success:hover:not(:disabled)');
    assert.match(hover, /var\(--color-success\)/, 'hover stays on the success token');
    assert.match(hover, /var\(--bg-primary\)/, 'hover uses a theme token, not a magic colour');
    assert.doesNotMatch(hover, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, 'no hardcoded colour');
});
