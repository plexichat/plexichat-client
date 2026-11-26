/**
 * Generic message embeds can render a thumbnail even when the embed has no
 * title. That thumbnail used to emit alt="" -- meaningful image content with
 * no accessible name. Scalar source-contract check only: inspect the rendered
 * <img> attribute string. No happy-dom DOM deep-diff, no live-node formatting.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
  new URL('../../src/js/modules/messages/message-parser.js', import.meta.url),
  'utf8',
);

/** Attribute string of the generic-embed thumbnail <img>. */
function genericEmbedThumbnailTag(source) {
  const line = source.split('\n').find((l) =>
    l.includes('class="message-embed"') && l.includes('embed-thumbnail"><img'));
  assert.ok(line, 'expected a generic embed thumbnail <img> in message-parser.js');
  const match = /<img[^>]*>/.exec(line);
  assert.ok(match, 'expected an <img> in the generic embed thumbnail');
  return match[0];
}

test('titleless generic embed thumbnail exposes a named alt', () => {
  const tag = genericEmbedThumbnailTag(SOURCE);
  assert.match(tag, /\balt\s*=\s*"/, 'the thumbnail must carry an alt attribute');
  assert.match(tag, /'Embedded image thumbnail'/,
    'a titleless thumbnail needs a non-empty, descriptive alt fallback');
  assert.equal(tag.includes(": ''"), false,
    'thumbnail alt must not fall back to an empty string');
  assert.equal(/alt\s*=\s*""/.test(tag), false, 'no empty-alt thumbnail');
});

test('titled embeds keep the title-derived thumbnail alt', () => {
  const tag = genericEmbedThumbnailTag(SOURCE);
  assert.match(tag, /title \? title \+ ' thumbnail'/,
    'a titled embed must still name the thumbnail from its title');
});
