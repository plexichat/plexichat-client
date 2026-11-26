/**
 * Server-invite embed fallback icon: center the initials in the reserved frame.
 *
 * `MessageParser.renderServerInviteEmbed()` emits, when an invite has no icon
 * URL, `<div class="embed-thumbnail embed-thumbnail-fallback"><span>PC</span></div>`.
 * `.embed-thumbnail` reserves a square frame but had no `display` rule, so the
 * bare `<span>` sat at the frame's top-left corner instead of being centered
 * like every other avatar in the client. This centers the initials and uses
 * the design system's label-on-fill ink so they stay readable on the generated
 * avatar color. The reserved frame itself is untouched.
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

test('fallback server-invite initials are centered in the reserved frame', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-thumbnail-fallback');
    assert.match(rule, /display:\s*flex\s*;/, 'frame must be a flex container');
    assert.match(rule, /align-items:\s*center\s*;/, 'initials must be vertically centered');
    assert.match(rule, /justify-content:\s*center\s*;/, 'initials must be horizontally centered');
    assert.match(rule, /color:\s*var\(--[a-z0-9-]+\)\s*;/, 'initials need a token-backed ink for contrast');
});

test('already-fixed embed surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /min-width:\s*0\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /overflow-wrap:\s*anywhere\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\b/, 'thumbnail frame fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /width:\s*var\(--[a-z0-9-]+\)\s*;/, 'token-backed frame width preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\b/, 'UI-5r9 field stack preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'UI-5r8 poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'UI-5r8 badge fix preserved');
});
