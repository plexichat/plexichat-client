/**
 * Webhook "Signed" badge styling guard.
 *
 * server-settings-data.js appends
 * `<span class="webhook-item-badge" ...>Signed</span>` inside
 * `.webhook-item-name` when a webhook requires signed deliveries. The class
 * had no CSS rule anywhere in the committed cascade, so the status inherited
 * the name's 600 weight / page ink and sat flush against the title
 * ("MyWebhookSigned") -- indistinguishable from the name itself.
 * Scalar CSS/JS assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/servers.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/servers/parts/server-settings-data.js');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
  const marker = `${selector} {`;
  const start = css.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
  return css.slice(open + 1, close);
}

test('server settings emits the Signed badge with the unruled class', () => {
  assert.match(
    js,
    /class="webhook-item-badge"[^>]*>Signed<\/span>/,
    'signed webhooks render a badge span inside the name',
  );
});

test('the Signed badge gets a themed pill with real spacing', () => {
  const rule = blockFor('.webhook-item-badge');
  assert.match(rule, /display:\s*inline-block\s*;/, 'pill needs an inline-block box');
  assert.match(rule, /margin-left:\s*var\(--space-xs\)\s*;/, 'separate badge from the webhook name');
  assert.match(rule, /padding:\s*1px 6px\s*;/, 'pill needs breathing room');
  assert.match(rule, /background:\s*var\(--accent-soft\)\s*;/, 'quiet themed surface');
  assert.match(rule, /color:\s*var\(--accent-ink\)\s*;/, 'themed readable ink');
  assert.match(rule, /font-size:\s*var\(--text-2xs\)\s*;/, 'smaller than the title');
  assert.match(rule, /white-space:\s*nowrap\s*;/, 'badge must not wrap');
});

test('the badge rule introduces no hard-coded colours', () => {
  const rule = blockFor('.webhook-item-badge');
  assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b/, 'badge ink/fill must stay theme-aware');
});
