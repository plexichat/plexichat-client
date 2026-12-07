/**
 * Federated presence state styling guard for the shared status indicator.
 *
 * join.js paints remote member rows with `.status-indicator <presence>`.
 * cards.css defined only online / offline / checking, so an idle, dnd or
 * invisible remote user rendered a bare circle with no fill. Those three
 * states now reuse the same theme tokens as the members sidebar presence
 * dots. Scalar CSS/JS source assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/cards.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/join.js');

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

test('join.js emits presence-suffixed status indicators on remote rows', () => {
  assert.match(js, /'status-indicator ' \+\s*String\(user\.presence/,
    'remote member rows get a presence-suffixed status indicator');
  assert.match(js, /'status-indicator ' \+\s*String\(status/,
    'live federated presence updates keep the presence suffix');
});

test('idle, dnd and invisible presence states have themed fills', () => {
  const expected = [
    ['.status-indicator.idle', '--warning'],
    ['.status-indicator.dnd', '--error'],
    ['.status-indicator.invisible', '--text-muted'],
  ];
  for (const [selector, token] of expected) {
    const rule = blockFor(selector);
    assert.match(rule, new RegExp(`background:\\s*var\\(${token}\\)\\s*;`),
      `${selector} uses ${token}`);
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b/, `${selector} must stay theme-aware`);
  }
});
