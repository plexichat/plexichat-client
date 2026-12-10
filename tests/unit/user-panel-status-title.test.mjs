/**
 * Narrow regression: the user-panel status line must stay one ellipsised row
 * and keep its full text recoverable from title.
 *
 * `.user-info .status` had no overflow handling while the column next to the
 * actions is only ~85px wide. A custom status (arbitrary text plus an optional
 * emoji) is rendered there by several writers, so a spaced status wrapped the
 * 64px panel to ~120px and an unbroken one painted 277px of text across the
 * sidebar and the controls. #status-display also shipped with a static
 * title="Your current status" that no writer ever updated. The CSS now
 * ellipsises like the username beside it, and every writer goes through
 * setUserPanelStatus(), which mirrors the label into title.
 * Scalar CSS/JS assertions only -- no DOM, no happy-dom, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/layout/user-panel.css').replace(/\/\*[\s\S]*?\*\//g, '');
const html = read('../../src/app.html');
const helper = read('../../src/js/ui/user-panel-status.js');
const writers = {
  'app/user-panel.js': read('../../src/js/app/user-panel.js'),
  'friends/events/index.js': read('../../src/js/friends/events/index.js'),
  'websocket-dispatch.js': read('../../src/js/websocket-dispatch.js'),
};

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

test('status is a single ellipsised line like the username above it', () => {
  const block = blockFor('.user-info .status');
  assert.match(block, /white-space:\s*nowrap\s*;/);
  assert.match(block, /overflow:\s*hidden\s*;/);
  assert.match(block, /text-overflow:\s*ellipsis\s*;/);
  assert.match(block, /max-width:\s*100%\s*;/);
});

test('the helper writes text and title from one label', () => {
  assert.match(helper, /const label = text == null \? "" : String\(text\);/);
  assert.match(helper, /status\.textContent\s*=\s*label\s*;/);
  assert.match(helper, /status\.title\s*=\s*label\s*;/);
});

for (const [name, source] of Object.entries(writers)) {
  test(`${name} routes status writes through setUserPanelStatus`, () => {
    assert.match(source, /from ['"][^'"]*user-panel-status\.js['"]/, 'imports the helper');
    assert.match(source, /setUserPanelStatus\(/, 'calls the helper');
    assert.equal(
      /\bstatus(?:Display)?\.textContent\s*=/.test(source),
      false,
      'no direct textContent write may bypass the title mirror',
    );
  });
}

test('the panel markup keeps the status hook and an initial title', () => {
  assert.match(html, /class="status"\s+id="status-display"\s+title="[^"]+"/);
});
