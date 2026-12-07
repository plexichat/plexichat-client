/**
 * Webhook settings render a custom avatar as `<img class="webhook-item-avatar">`
 * (server-settings-data.js). CSS only had a descendant `.webhook-item-avatar img`
 * rule, which never matches that element, so the fixed 40x40 circle relied on
 * the replaced element's default `object-fit: fill` and squashed any non-square
 * webhook avatar. The element itself now uses `object-fit: cover` inside the
 * same token-backed frame. Scalar CSS-text assertions only -- no happy-dom
 * DOM diff, no live nodes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
  new URL('../../src/css/features/servers.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block of an exact selector, with comments already stripped. */
function ruleBody(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(CSS);
  assert.ok(match, `missing CSS rule: ${selector}`);
  return match[2];
}

test('webhook avatar element fits non-square images with cover', () => {
  const block = ruleBody('.webhook-item-avatar');
  assert.match(block, /object-fit:\s*cover\s*;/, 'avatar must be cropped-to-fit, not stretched');
  assert.doesNotMatch(block, /object-fit:\s*fill\s*;/, 'fill is the distortion this change fixes');
});

test('webhook avatar keeps its square frame and token-backed background', () => {
  assert.match(
    CSS,
    /\.webhook-item-avatar,\s*\.webhook-item-avatar-fallback\s*\{[^}]*width:\s*40px\s*;[^}]*height:\s*40px\s*;[^}]*background:\s*var\(--bg-tertiary\)\s*;/,
    'layout and token-backed fill are unchanged',
  );
});

test('nested-avatar image rule is preserved', () => {
  assert.match(ruleBody('.webhook-item-avatar img'), /object-fit:\s*cover\s*;/, 'existing nested img rule stays intact');
});
