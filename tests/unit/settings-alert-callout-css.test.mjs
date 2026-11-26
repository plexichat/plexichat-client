/**
 * Settings dialog callout styling guard.
 *
 * settings.html's Delete Account and Request Data Export dialogs wrap their
 * safeguard/step lists in `.alert.alert-danger` / `.alert.alert-info`, but no
 * committed CSS rule styled those classes, and the base reset clears
 * `list-style`. The warning and info blocks therefore rendered as bare,
 * unseparated text with no semantic tint. Scalar CSS/HTML assertions only --
 * no happy-dom DOM diff.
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

test('the settings dialogs really render two alert callouts with lists', () => {
  assert.match(html, /class="alert alert-danger"/, 'Delete Account warning callout');
  assert.match(html, /class="alert alert-info"/, 'Request Data Export how-it-works callout');
  const alerts = html.match(/class="alert alert-/g) || [];
  assert.equal(alerts.length, 2, 'exactly two settings callouts');
  assert.match(html, /class="alert alert-danger"[\s\S]*?<ul>/, 'danger callout holds a safeguards list');
  assert.match(html, /class="alert alert-info"[\s\S]*?<ul>/, 'info callout holds a steps list');
});

test('settings callouts get a padded, themed surface', () => {
  const rule = blockFor('body.settings-page .alert');
  assert.match(rule, /padding:\s*var\(--space-md\)\s*;/, 'callout needs breathing room');
  assert.match(rule, /margin-bottom:\s*var\(--space-md\)\s*;/, 'callout is separated from the form');
  assert.match(rule, /background:\s*var\(--bg-tertiary\)\s*;/, 'callout surface uses a theme token');
  assert.match(rule, /color:\s*var\(--text-primary\)\s*;/, 'callout copy uses themed page ink');
  assert.match(rule, /border:\s*1px solid var\(--border\)\s*;/, 'callout keeps a themed edge');
  assert.match(rule, /border-left-width:\s*4px\s*;/, 'semantic edge is distinguishable');
});

test('danger and info callouts carry distinct semantic edge ink', () => {
  const danger = blockFor('body.settings-page .alert-danger');
  const info = blockFor('body.settings-page .alert-info');
  assert.match(danger, /border-left-color:\s*var\(--error\)\s*;/, 'destructive warning reads as danger');
  assert.match(info, /border-left-color:\s*var\(--accent\)\s*;/, 'informational callout reads as info');
  assert.notEqual(danger, info, 'the two variants are not identical');
});

test('callout safeguard and step lists regain markers and spacing', () => {
  const ul = blockFor('body.settings-page .alert ul');
  assert.match(ul, /list-style:\s*disc\s*;/, 'reset-cleared markers are restored');
  assert.match(ul, /padding-left:\s*1\.25em\s*;/, 'list is indented inside the callout');
  assert.match(ul, /margin-top:\s*var\(--space-sm\)\s*;/, 'list is separated from the lead-in');
  const li = blockFor('body.settings-page .alert li \+ li');
  assert.match(li, /margin-top:\s*4px\s*;/, 'safeguards and steps are separated');
});

test('the callout fix introduces no hard-coded colours', () => {
  const at = css.indexOf('body.settings-page .alert {');
  assert.notEqual(at, -1);
  const added = css.slice(at);
  assert.doesNotMatch(added, /#[0-9a-fA-F]{3,8}\b/, 'all callout ink/fill must stay theme-aware');
});
