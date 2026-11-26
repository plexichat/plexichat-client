/**
 * The `.mention-autocomplete` dropdown must use a theme surface token for its
 * background, like the other floating overlays (`.context-menu`,
 * `.emoji-picker`, `.pcx-palette-panel`, the canonical `.tooltip`, ...).
 *
 * The committed stylesheet declares `background: var(--bg-secondary)` for the
 * dropdown. This guard keeps that token-backed declaration explicit so a
 * future cleanup cannot silently replace it with a hard-coded colour literal.
 *
 * This is a scalar CSS-contract check: read the stylesheet as text and assert
 * the declaration exists. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'components/mentions.css'),
    'utf8',
);

/** Return the declaration body of the first exact `.mention-autocomplete { ... }` rule. */
function mentionAutocompleteRule(source) {
    const match = /(^|\})\s*\.mention-autocomplete\s*\{([\s\S]*?)\}/m.exec(source);
    assert.ok(match, 'expected an exact `.mention-autocomplete { ... }` rule in mentions.css');
    return match[2];
}

test('mention autocomplete uses the committed theme surface background token', () => {
    const rule = mentionAutocompleteRule(CSS);
    assert.match(
        rule,
        /background:\s*var\(--bg-secondary\)\s*;/,
        '.mention-autocomplete must declare `background: var(--bg-secondary)` as a theme token',
    );
});

test('mention autocomplete background is token-backed, not a hard-coded colour literal', () => {
    const rule = mentionAutocompleteRule(CSS);
    assert.doesNotMatch(
        rule,
        /background[^;]*#(?:[0-9a-f]{3,8})\b|background[^;]*oklch\(|background[^;]*rgb\(/i,
        '.mention-autocomplete background must not use a hard-coded colour literal',
    );
});
