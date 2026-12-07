/**
 * Artifact-editor host min-height needs a plain fallback for older engines.
 *
 * The doubled-class rule used to declare only `min-height: max(360px, 60vh)`.
 * Engines that do not implement the CSS max() function discard the whole
 * declaration, so the host fell back to launcher.css's `min-height: 0` and
 * collapsed (broken editor layout). A plain `min-height: 360px` immediately
 * before it gives those engines a usable floor, while engines with max()
 * support still apply the later declaration - modern appearance unchanged.
 *
 * Reads the stylesheet directly - string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const FIXES_CSS = readFileSync(
  new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url),
  'utf8',
);

const SELECTOR = '.plexisuite-artifact-editor-host.plexisuite-artifact-editor-host';

/** Declaration block for the first exact-selector rule (comments stripped). */
function blockFor(selector) {
  const plain = FIXES_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const marker = `${selector} {`;
  const start = plain.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = plain.indexOf('{', start);
  const close = plain.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
  return plain.slice(open + 1, close);
}

test('editor host keeps its modern max() min-height floor', () => {
  const block = blockFor(SELECTOR);
  assert.match(
    block,
    /min-height:\s*max\(\s*360px\s*,\s*60vh\s*\)/,
    'engines with max() support must keep the responsive floor',
  );
});

test('editor host declares a plain min-height fallback before the max() value', () => {
  const block = blockFor(SELECTOR);
  const plain = block.search(/min-height:\s*360px\s*;/);
  const modern = block.search(/min-height:\s*max\(\s*360px\s*,\s*60vh\s*\)/);
  assert.notEqual(plain, -1, 'a plain min-height:360px fallback is required for engines without max()');
  assert.notEqual(modern, -1, 'min-height:max(...) must remain so modern appearance is unchanged');
  assert.ok(
    plain < modern,
    'the plain fallback must precede the max() declaration so max() wins where supported',
  );
});
