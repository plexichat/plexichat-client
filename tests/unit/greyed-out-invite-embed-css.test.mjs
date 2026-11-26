/**
 * Self-sent server-invite embeds must actually render as "greyed out".
 *
 * `MessageParser.renderServerInviteEmbed()` appends `greyed-out` to the
 * `.message-embed` wrapper when the viewer sent the invite (and disables the
 * action button). That class had no CSS rule anywhere in the tree, so the
 * whole card - server icon thumbnail, accent border, title, description and
 * member field - stayed at full visual emphasis and looked identical to an
 * invite the viewer could still act on. De-emphasize the card so its state
 * is visible beyond the disabled button.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM diffing.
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
const PARSER = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-parser.js', import.meta.url)),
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

test('renderer emits greyed-out on self-sent invite embeds (non-vacuity)', () => {
    assert.match(
        PARSER,
        /isOwn \? ' greyed-out' : ''/,
        'server invite embeds must carry the greyed-out class for this rule to matter',
    );
});

test('greyed-out invite card is de-emphasized below full opacity', () => {
    const rule = ruleBody(CSS, '.message-embed.greyed-out');
    const m = /opacity:\s*(0?\.\d+|0)\s*;/.exec(rule);
    assert.ok(m, 'greyed-out must set an opacity below 1 to dim the whole card');
    assert.ok(Number(m[1]) < 1, `greyed-out opacity ${m[1]} must be below 1`);
});

test('already-fixed embed and attachment surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    const body = ruleBody(CSS, '.message-embed .embed-body');
    assert.match(body, /min-width:\s*0\b/, 'body wrap fix preserved');
    assert.match(body, /overflow-wrap:\s*anywhere\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\b/, 'thumbnail frame fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail-fallback'), /justify-content:\s*center\b/, 'fallback centering fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\b/, 'field stack fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-image img'), /max-width:\s*100%\s*;/, 'generic embed image fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'video poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'video badge fix preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio row fix preserved');
});
