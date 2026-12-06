/**
 * Bot-token readability guard for the settings Applications card.
 *
 * .bot-token-display is a non-wrapping flex row holding a long urlsafe token
 * in #bot-token-value beside the Copy / Reveal / Regenerate buttons. Because
 * the row inherits `word-break: break-all`, the token span's min-content
 * width is a single character. On a 320px settings card the buttons consumed
 * the row and the token collapsed into a ~1-char-per-line vertical column
 * over 1000px tall, with the actions stranded in the middle of it.
 *
 * The fix lets the row wrap and gives the token a character-based width floor
 * so the secret breaks into readable lines; long tokens still break via the
 * existing rule. String/scalar assertions only, no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/messages.css');
const html = read('../../src/settings.html');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

const display = blockFor('.bot-token-display');
const token = blockFor('.bot-token-display #bot-token-value');

test('settings renders the bot token beside three action buttons', () => {
    const start = html.indexOf('<div class="bot-token-display" id="bot-token-display">');
    assert.notEqual(start, -1, 'bot token display missing from settings.html');
    const markup = html.slice(start, html.indexOf('</div>', start));
    assert.match(markup, /id="bot-token-value"/);
    assert.equal((markup.match(/<button\b/g) || []).length, 3);
});

test('the bot token row stays flex but may wrap', () => {
    assert.match(display, /display:\s*flex\s*;/);
    assert.match(display, /flex-wrap:\s*wrap\s*;/, 'narrow cards need the actions to flow below the token');
    assert.doesNotMatch(display, /flex-wrap:\s*nowrap\s*;/);
});

test('the long token still breaks but cannot collapse to one character', () => {
    assert.match(display, /word-break:\s*break-all\s*;/, 'the existing long-token break must stay');
    assert.match(token, /min-width:\s*(\d+)ch\s*;/, 'token needs a character-based width floor');
    assert.doesNotMatch(token, /min-width:\s*\d+px\s*;/, 'use a font-relative floor, not a magic pixel');
    assert.ok(Number(token.match(/min-width:\s*(\d+)ch\s*;/)[1]) >= 8,
        'the floor must span more than a couple of characters');
});
