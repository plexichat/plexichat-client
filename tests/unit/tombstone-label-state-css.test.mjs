/**
 * Tombstone state caption — scalar CSS/JS text assertions only.
 *
 * `renderTombstoneHTML()` in message-renderer.js emits the tombstone's state
 * caption ("Message deleted by user" / "Message removed by Automod") in a
 * bare `<span class="tombstone-label">`. The class had no CSS rule anywhere
 * in the committed tree, so the caption inherited the row's normal body
 * weight and read at the same emphasis as its timestamp while the optional
 * `.automod-audit-link` beside it carried accent ink and an underline. Give
 * it a semibold weight from the existing type token; colour is untouched so
 * the deleted/AutoMod ink states stay exactly as authored.
 * Scalar / attribute assertions only — no happy-dom DOM build or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const RENDERER = readFileSync(
    new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule in features/messages.css`);
}

test('renderer emits a tombstone state caption (non-vacuity)', () => {
    assert.match(RENDERER, /class="tombstone-label"/, 'tombstone must render .tombstone-label');
    assert.match(RENDERER, /renderTombstoneHTML/, 'caption belongs to the tombstone renderer');
    assert.match(RENDERER, /message-tombstone-automod/, 'both tombstone states are rendered');
});

test('tombstone caption gains token-backed emphasis', () => {
    const rule = blockFor('.tombstone-label');
    assert.match(rule, /font-weight:\s*var\(--weight-semibold\)\s*;/, 'caption weight must come from the type-scale token');
});

test('tombstone caption fix introduces no hard-coded colours or ink changes', () => {
    const rule = blockFor('.tombstone-label');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/, 'no hard-coded colours');
    assert.doesNotMatch(rule, /\bcolor\s*:/, 'colour states stay exactly as authored');
    assert.doesNotMatch(rule, /font-style\s*:/, 'tombstone italic stays intact');
});

test('already-fixed tombstone and message surfaces remain intact', () => {
    assert.match(blockFor('.message-tombstone-text'), /color:\s*var\(--color-text-muted,\s*var\(--text-muted\)\)\s*;/, 'muted tombstone ink preserved');
    assert.match(blockFor('.message-tombstone-automod .message-tombstone-text'), /color:\s*var\(--warning\)\s*;/, 'automod warning ink preserved');
    assert.match(blockFor('.automod-audit-link'), /color:\s*var\(--accent-ink\)\s*;/, 'audit link accent ink preserved');
    assert.match(blockFor('.message-edited'), /color:\s*var\(--text-muted\)\s*;/, 'edited marker preserved');
    assert.match(blockFor('.reply-preview.reply-not-loaded'), /font-style:\s*normal\s*;/, 'reply-not-loaded fix preserved');
});
