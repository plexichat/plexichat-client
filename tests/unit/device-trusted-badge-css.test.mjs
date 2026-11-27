/**
 * Known-devices "trusted" badge styling guard.
 *
 * devices.js renders `<span class="device-trusted">(trusted)</span>` inside
 * `.session-device`, which paints the device name in --text-primary at 500
 * weight with nowrap/ellipsis. With no CSS rule of its own the marker read as
 * part of the name ("My Laptop(trusted)") instead of a distinct status. The
 * badge now gets a quiet themed pill with real spacing, matching the other
 * settings badges.
 * Scalar CSS/JS assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/cards.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/settings/sessions/devices.js');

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

test('known-devices row emits the trusted marker as a classed span', () => {
  assert.match(js, /<span class="device-trusted">\(trusted\)<\/span>/,
    'trusted devices render a classed marker span inside the name row');
});

test('the trusted marker is a themed pill with real spacing', () => {
  const rule = blockFor('.device-trusted');
  assert.match(rule, /display:\s*inline-block\s*;/, 'pill needs an inline-block box');
  assert.match(rule, /margin-left:\s*var\(--space-xs\)\s*;/, 'separate marker from the device name');
  assert.match(rule, /padding:\s*1px 6px\s*;/, 'pill needs breathing room');
  assert.match(rule, /background:\s*var\(--accent-soft\)\s*;/, 'quiet themed surface');
  assert.match(rule, /color:\s*var\(--accent-ink\)\s*;/, 'themed readable ink');
  assert.match(rule, /font-size:\s*var\(--text-2xs\)\s*;/, 'smaller than the device name');
  assert.match(rule, /white-space:\s*nowrap\s*;/, 'marker must not wrap');
});

test('the marker rule introduces no hard-coded colours', () => {
  const rule = blockFor('.device-trusted');
  assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b/, 'marker ink/fill must stay theme-aware');
});
