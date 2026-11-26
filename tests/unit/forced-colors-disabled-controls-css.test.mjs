/**
 * Windows High Contrast / `forced-colors: active` disabled-control regression.
 *
 * Disabled controls used to be distinguished only by opacity and author
 * colours (`--text-muted`, `--border-strong`, ...). forced-colors collapses
 * those author colours onto the system Canvas/CanvasText pair, and several
 * disabled controls have no non-colour cue at all, so the disabled state
 * vanished. reset.css now maps disabled ink and boundaries to the system
 * GrayText colour inside a forced-colors block, including the remaining
 * disabled-capable control types and ARIA-disabled custom controls. Normal
 * themes are untouched.
 *
 * Tests read the stylesheet as text and assert scalar CSS contracts only --
 * no DOM construction and no deep object diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));
const RESET_CSS = fs.readFileSync(path.join(CSS_DIR, 'base/reset.css'), 'utf8');

/** Declaration bodies of every `@media (forced-colors: active)` block. */
function forcedColorsBlocks(source) {
  const marker = '@media (forced-colors: active)';
  const blocks = [];
  let from = 0;
  let open;
  while ((open = source.indexOf(marker, from)) !== -1) {
    const brace = source.indexOf('{', open);
    assert.notEqual(brace, -1, 'forced-colors block has no opening brace');
    let depth = 0;
    let end = -1;
    for (let i = brace; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    assert.notEqual(end, -1, 'unbalanced forced-colors block');
    blocks.push(source.slice(brace + 1, end));
    from = end + 1;
  }
  return blocks;
}

const blocks = forcedColorsBlocks(RESET_CSS);
const disabledBlock = blocks.find((body) => /:disabled\b/.test(body));

test('a forced-colors block covers every disabled control type', () => {
  assert.ok(disabledBlock, 'expected a forced-colors block with a :disabled selector');
  for (const selector of [
    'button:disabled', 'input:disabled', 'select:disabled', 'textarea:disabled',
    'fieldset:disabled', 'optgroup:disabled', 'option:disabled',
    '[disabled]', '[aria-disabled="true"]',
  ]) {
    assert.ok(disabledBlock.includes(selector), `${selector} must be covered by the forced-colors rule`);
  }
});

test('forced-colors maps disabled ink and boundary to GrayText', () => {
  assert.ok(disabledBlock, 'expected a forced-colors block with a :disabled selector');
  assert.match(disabledBlock, /color:\s*GrayText\s*;/,
      'GrayText is the system colour for disabled text');
  assert.match(disabledBlock, /border-color:\s*GrayText\s*;/,
      'a disabled boundary must also use a system colour');
  assert.doesNotMatch(disabledBlock, /var\(--/,
      'author tokens are collapsed in forced-colors and cannot be relied on');
});

test('the forced-colors override does not force colours back to author values', () => {
  assert.doesNotMatch(RESET_CSS, /forced-color-adjust\s*:\s*none/,
      'forced-color-adjust: none would suppress the very system colours we rely on');
});
