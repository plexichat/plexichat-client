/**
 * Generic message embeds and custom emoji reaction buttons used to render
 * informative images with alt="", hiding them from assistive technology.
 * Scalar source-contract check only: inspect attribute strings. No DOM
 * deep-diff and no live-node formatting.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const EMBED_SOURCE = fs.readFileSync(
  new URL('../../src/js/modules/messages/message-parser.js', import.meta.url),
  'utf8',
);
const REACTION_SOURCE = fs.readFileSync(
  new URL('../../src/js/bot-interaction.js', import.meta.url),
  'utf8',
);

test('generic embed thumbnail and image have named alt attributes', () => {
  const thumbTag = '<img src="${escapeHtml(thumbnailUrl)}" alt="${title ? title + \' thumbnail\' : \'Embedded image thumbnail\'}">';
  const imageTag = '<img src="${escapeHtml(imageUrl)}" alt="${title || \'Embedded image\'}">';
  assert.ok(EMBED_SOURCE.includes(thumbTag), 'thumbnail alt must be derived from the embed title');
  assert.ok(EMBED_SOURCE.includes(imageTag), 'embed image alt must name the image');
  assert.ok(!EMBED_SOURCE.includes('<img src="${escapeHtml(thumbnailUrl)}" alt="">'), 'no empty-alt thumbnail');
  assert.ok(!EMBED_SOURCE.includes('<img src="${escapeHtml(imageUrl)}" alt="">'), 'no empty-alt embed image');
});

test('custom emoji reaction image exposes a name', () => {
  assert.ok(
    REACTION_SOURCE.includes("var emojiAlt = btn.emoji.name ? ':' + String(btn.emoji.name) + ':' : 'Custom reaction emoji';"),
    'reaction alt must use the emoji name when available',
  );
  assert.ok(
    REACTION_SOURCE.includes("alt=\"' + escapeAttribute(emojiAlt) + '\""),
    'reaction <img> must emit the named alt',
  );
  assert.ok(!/interaction-emoji[^\n]*alt=""/.test(REACTION_SOURCE), 'reaction <img> must not have an empty alt');
});
