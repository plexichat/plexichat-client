/**
 * The `.mention-autocomplete` dropdown must read the same elevated surface
 * token as every other floating overlay (`.context-menu`, `.emoji-picker`,
 * `.pcx-palette-panel`, the canonical `.tooltip`, ...).
 *
 * It previously used `--bg-secondary`, which is the page/sidebar fill (15% on
 * dark). A fixed-position autocomplete sitting on that same surface had no
 * contrasting fill behind its hairline border, so it blended into the page.
 * `--bg-elevated` gives the dropdown a distinct fill (19% dark / 100% light),
 * restoring depth without introducing any new magic colour literal.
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

test('mention autocomplete uses the elevated surface background token', () => {
    const rule = mentionAutocompleteRule(CSS);
    assert.match(
        rule,
        /background:\s*var\(--bg-elevated\)\s*;/,
        '.mention-autocomplete must declare `background: var(--bg-elevated)` so it does not share the page fill',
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
