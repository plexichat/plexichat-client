/**
 * Preset-card info wrapper styling guard.
 *
 * `loadOnboardingPresets()` in server-settings-data.js emits each preset card
 * with `<div class="feature-preset-info"><h4>name</h4><p>blurb</p></div>`.
 * The class had no CSS rule in the committed tree, so the name and blurb used
 * UA defaults and ran together with body text, unlike the onboarding-grid
 * render path's token-styled `.feature-preset-name` / `.feature-preset-desc`.
 * The wrapper now gets a compact themed column with token-backed type.
 * Scalar CSS/JS source assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/cards.css').replace(/\/\*[\s\S]*?\*\//g, '');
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

test('onboarding presets emit the classed info wrapper with name and blurb', () => {
  assert.match(js, /<div class="feature-preset-info">\s*\n?\s*<h4>/,
    'preset card renders a classed info wrapper around the name/blurb');
});

test('the preset info wrapper is a compact shrinkable column', () => {
  const rule = blockFor('.feature-preset-info');
  assert.match(rule, /display:\s*flex\s*;/, 'stacks name over blurb');
  assert.match(rule, /flex-direction:\s*column\s*;/, 'vertical stack');
  assert.match(rule, /min-width:\s*0\s*;/, 'lets long blurbs shrink inside the card');
});

test('preset name and blurb use themed type tokens', () => {
  const name = blockFor('.feature-preset-info h4');
  assert.match(name, /font-size:\s*var\(--text-sm\)\s*;/, 'name type scale token');
  assert.match(name, /color:\s*var\(--text-primary\)\s*;/, 'name ink token');
  assert.match(name, /margin:\s*0\s*;/, 'no UA heading margin');
  const blurb = blockFor('.feature-preset-info p');
  assert.match(blurb, /font-size:\s*var\(--text-xs\)\s*;/, 'blurb type scale token');
  assert.match(blurb, /color:\s*var\(--text-muted\)\s*;/, 'blurb ink token');
  assert.match(blurb, /margin:\s*0\s*;/, 'no UA paragraph margin');
});

test('the preset info rules introduce no hard-coded colours', () => {
  for (const selector of ['.feature-preset-info', '.feature-preset-info h4', '.feature-preset-info p']) {
    assert.doesNotMatch(blockFor(selector), /#[0-9a-fA-F]{3,8}\b/, `${selector} must stay theme-aware`);
  }
});
