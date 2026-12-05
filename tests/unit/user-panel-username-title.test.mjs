/**
 * Narrow regression: truncated user-panel username must keep a useful title.
 *
 * `.user-info .username` (src/css/layout/user-panel.css) ellipsizes long
 * names in the narrow channel sidebar, but #username-display shipped with
 * only the static HTML title "Your username" and updateUserPanel() -- its
 * sole writer -- set textContent without ever updating title. A truncated
 * name therefore showed the generic label on hover instead of the full
 * username. The fix mirrors the same username value into `title`.
 * Scalar CSS/JS/HTML assertions only -- no DOM, no happy-dom, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/layout/user-panel.css').replace(/\/\*[\s\S]*?\*\//g, '');
const html = read('../../src/app.html');
const js = read('../../src/js/app/user-panel.js');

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

test('username is ellipsised, so the full name needs a title to stay recoverable', () => {
  const block = blockFor('.user-info .username');
  assert.match(block, /white-space:\s*nowrap\s*;/);
  assert.match(block, /overflow:\s*hidden\s*;/);
  assert.match(block, /text-overflow:\s*ellipsis\s*;/);
});

test('the static HTML title is only the generic label, not the name', () => {
  assert.match(html, /id="username-display"\s+title="Your username"/);
});

test('updateUserPanel mirrors the username into title alongside textContent', () => {
  const start = js.indexOf('export async function updateUserPanel()');
  assert.notEqual(start, -1, 'updateUserPanel not found');
  const end = js.indexOf('export function formatUserStatus', start);
  assert.notEqual(end, -1, 'formatUserStatus not found after updateUserPanel');
  const body = js.slice(start, end);
  assert.match(body, /username\.textContent\s*=\s*AppState\.currentUser\.username\s*;/);
  assert.match(body, /username\.title\s*=\s*AppState\.currentUser\.username\s*\|\|\s*""/);
});
