/**
 * Fullscreen modal height needs a plain fallback for older engines.
 *
 * `.modal-content.modal-fullscreen` used to declare only `height: 100dvh`.
 * Browsers that do not understand the `dvh` unit discard the whole declaration,
 * so a fullscreen modal lost its viewport height and collapsed to its content
 * (broken layout). Adding the widely supported `height: 100vh` immediately
 * before it gives those engines a usable height, while every engine that does
 * support `dvh` still applies the later declaration - modern appearance is
 * unchanged.
 *
 * Reads the stylesheet directly - string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MODALS_CSS = readFileSync(
  new URL('../../src/css/components/modals.css', import.meta.url),
  'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
  const plain = MODALS_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const marker = `${selector} {`;
  const start = plain.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = plain.indexOf('{', start);
  const close = plain.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
  return plain.slice(open + 1, close);
}

test('fullscreen modal keeps its modern dynamic-viewport height', () => {
  const block = blockFor('.modal-content.modal-fullscreen');
  assert.match(
    block,
    /height:\s*100dvh\b/,
    'engines with dvh support must keep the dynamic viewport height',
  );
});

test('fullscreen modal declares a plain height fallback before the dvh value', () => {
  const block = blockFor('.modal-content.modal-fullscreen');
  const vh = block.search(/height:\s*100vh\b/);
  const dvh = block.search(/height:\s*100dvh\b/);
  assert.notEqual(vh, -1, 'a plain height:100vh fallback is required for engines without dvh');
  assert.notEqual(dvh, -1, 'height:100dvh must remain so modern appearance is unchanged');
  assert.ok(
    vh < dvh,
    'the plain fallback must precede the dvh declaration so dvh wins where supported',
  );
});
