/**
 * Embed field labels and values: `MessageParser.renderGenericEmbed()` and
 * `renderServerInviteEmbed()` emit `<span class="field-name">…</span><span
 * class="field-value">…</span>` inside a plain `<div class="embed-field">`
 * with no whitespace between the two spans. With no CSS rule both stay
 * inline, so the label and its user-supplied value run together on one line
 * ("Members5") and the field is unreadable. The field must be a shrinkable
 * column flex container so the value sits under the label and long values
 * wrap inside the clipped embed card.
 *
 * Scalar CSS-text assertions only; the stylesheet is read as text and rule
 * bodies are compared as strings. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'features/messages.css'),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in features/messages.css`);
    return match[2];
}

test('embed field stacks its label above its value inside the card', () => {
    const field = ruleBody(CSS, '.message-embed .embed-field');
    assert.match(field, /display:\s*flex\s*;/, 'field must be a flex container');
    assert.match(field, /flex-direction:\s*column\s*;/, 'value must sit below the label, not inline beside it');
    assert.match(field, /gap:\s*var\(--[a-z0-9-]+\)\s*;/, 'label/value spacing must come from a design token');
    assert.match(field, /min-width:\s*0\s*;/, 'field must shrink so long values wrap instead of widening the card');
});

test('already-fixed embed surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /min-width:\s*0\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /overflow-wrap:\s*anywhere\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\b/, 'thumbnail frame fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'UI-5r8 poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'UI-5r8 badge fix preserved');
});
