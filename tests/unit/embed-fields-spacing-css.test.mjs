/**
 * Discord-style embeds wrap their field list in `.embed-fields`
 * (MessageParser.renderGenericEmbed() / renderServerInviteEmbed()). That
 * wrapper had no CSS rule in the committed tree: it stayed a plain block, so
 * consecutive fields ran together with no token gap and a long field could
 * widen the clipped card instead of shrinking inside it. The group must be a
 * shrinkable column with token spacing.
 *
 * Scalar CSS/JS text assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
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

test('message parser emits the embed fields wrapper (non-vacuity)', () => {
    assert.match(PARSER, /class="embed-fields"/, 'embeds must render .embed-fields');
    assert.match(PARSER, /<div class="embed-fields">/, 'wrapper must be a div emitted by the parser');
});

test('embed fields group is a shrinkable token-spaced column', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-fields');
    assert.match(rule, /display:\s*flex\s*;/, 'group must be a flex container');
    assert.match(rule, /flex-direction:\s*column\s*;/, 'fields stack vertically');
    assert.match(rule, /gap:\s*var\(--space-2\)\s*;/, 'field spacing must come from a design token');
    assert.match(rule, /min-width:\s*0\s*;/, 'group must shrink so long fields wrap inside the clipped card');
    assert.doesNotMatch(rule, /#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i, 'rule stays theme-aware');
});

test('already-fixed embed surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\b/, 'field stack preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-actions'), /margin-top:\s*var\(--space-2\)\s*;/, 'action spacing preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-title'), /color:\s*var\(--text-primary\)\s*;/, 'title ink preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-footer'), /color:\s*var\(--text-muted\)\s*;/, 'footer de-emphasis preserved');
});
