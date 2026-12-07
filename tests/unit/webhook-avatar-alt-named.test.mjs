/**
 * Server webhook settings render a custom avatar <img> when the webhook has
 * one. That image used to carry alt="", hiding a meaningful graphic from
 * assistive tech. Name the avatar from the webhook's name with a "Webhook"
 * fallback. Scalar source-contract check only: inspect the rendered <img>
 * attribute string. No happy-dom DOM deep-diff, no live-node formatting.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
  new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url),
  'utf8',
);

/** Attribute string of the webhook avatar <img>. */
function webhookAvatarTag(source) {
  const line = source.split('\n').find((l) => l.includes('class="webhook-item-avatar"'));
  assert.ok(line, 'expected a webhook avatar <img> in server-settings-data.js');
  const match = /<img[^>]*>/.exec(line);
  assert.ok(match, 'expected an <img> in the webhook avatar template');
  return match[0];
}

test('webhook avatar exposes a non-empty, name-derived alt', () => {
  const tag = webhookAvatarTag(SOURCE);
  assert.match(tag, /\balt\s*=\s*"/, 'the avatar must carry an alt attribute');
  assert.equal(/alt\s*=\s*""/.test(tag), false, 'no empty-alt webhook avatar');
  assert.match(
    tag,
    /alt="\$\{escapeAttribute\(w\.name \|\| 'Webhook'\)\} avatar"/,
    'the alt must name the webhook and fall back to "Webhook"',
  );
});
