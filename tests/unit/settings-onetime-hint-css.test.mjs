/**
 * Settings one-time token warning styling guard.
 *
 * settings.html emits `#bot-token-onetime-hint` with
 * `class="form-help onetime-hint"` while a freshly issued token is on screen,
 * but `.onetime-hint` had no CSS rule anywhere in the cascade. The urgent
 * "copy it now" warning therefore rendered as plain guidance copy next to the
 * routine token-care line. Scalar CSS/HTML assertions only -- no happy-dom DOM
 * diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/settings.css').replace(/\/\*[\s\S]*?\*\//g, '');
const html = read('../../src/settings.html');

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

test('settings really emits one one-time hint with the unruled class', () => {
  assert.match(
    html,
    /id="bot-token-onetime-hint"[^>]*class="[^"]*\bonetime-hint\b/,
    'one-time hint carries the onetime-hint class',
  );
  const hits = html.match(/class="[^"]*\bonetime-hint\b/g) || [];
  assert.equal(hits.length, 1, 'only the bot-token hint uses this class');
});

test('the one-time hint gets a themed warning surface', () => {
  const rule = blockFor('body.settings-page .onetime-hint');
  assert.match(rule, /display:\s*block\s*;/, 'plain flex help row becomes a block notice');
  assert.match(rule, /padding:\s*var\(--space-sm\)\s+var\(--space-md\)\s*;/, 'notice needs breathing room');
  assert.match(rule, /border-left:\s*3px solid var\(--warning\)\s*;/, 'semantic warning edge');
  assert.match(rule, /background:\s*var\(--bg-tertiary\)\s*;/, 'quiet themed surface');
  assert.match(rule, /color:\s*var\(--text-primary\)\s*;/, 'themed page ink');
});

test('the one-time hint rule introduces no hard-coded colours', () => {
  const at = css.indexOf('body.settings-page .onetime-hint {');
  assert.notEqual(at, -1);
  const added = css.slice(at);
  assert.doesNotMatch(added, /#[0-9a-fA-F]{3,8}\b/, 'all warning ink/fill must stay theme-aware');
});
