/**
 * Long typist names must not overflow the typing indicator.
 *
 * The indicator is a single flex row above the composer:
 *   <div class="typing-dots">…</div><span>{names} is typing</span>
 * Usernames are server-supplied and can be long unbroken tokens (32-char
 * handles, federated ids, wide-script names). A flex item defaults to
 * `min-width: auto`, so the label refuses to shrink below its longest word and
 * the row can push past the chat column on narrow/mobile panes. Give the row a
 * shrink floor and ellipsize the label; the full names stay in the polite live
 * region, which is what assistive tech announces.
 *
 * Scalar CSS/text checks only (no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { typingStatusText } from '../../src/js/modules/messages/typing-live-region.js';

const MESSAGES_CSS = fs.readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const MESSAGE_UI_JS = fs.readFileSync(
    new URL('../../src/js/modules/messages/message-ui.js', import.meta.url), 'utf8');

/** Body of the balanced `{ ... }` block opened by an exact `selector {` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const match = re.exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule`);
    return match[1];
}

test('the renderer emits the typist label as the flex row\'s last child', () => {
    assert.match(
        MESSAGE_UI_JS,
        /<div class="typing-dots"><span><\/span><span><\/span><span><\/span><\/div><span>\$\{escapeHtml\(text\)\}<\/span>/,
        'the label must stay the last span so the overflow rule targets it',
    );
});

test('the indicator row has a shrink floor inside the chat column', () => {
    const indicator = ruleBody(MESSAGES_CSS, '.typing-indicator');
    assert.match(
        indicator,
        /min-width:\s*0\s*;/,
        'a flex row must be allowed to shrink below its content',
    );
});

test('the typist label ellipsizes instead of overflowing', () => {
    const label = ruleBody(MESSAGES_CSS, '.typing-indicator > span:last-child');
    assert.match(label, /min-width:\s*0\s*;/, 'the label must be shrinkable');
    assert.match(label, /overflow:\s*hidden\s*;/);
    assert.match(label, /text-overflow:\s*ellipsis\s*;/);
    assert.match(label, /white-space:\s*nowrap\s*;/, 'one line, never a growing wrap');
});

test('truncation is visual only: the live region keeps every full name', () => {
    const long = 'a'.repeat(80);
    assert.equal(typingStatusText([long]), `${long} is typing`);
});
