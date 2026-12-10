/**
 * Poll message reflow regression (narrow widths).
 *
 * `.poll-question` and `.poll-option-text` hold user-controlled poll text. A
 * single unbroken token (URL, hash, base64) kept its min-content width, so the
 * flex `.poll-option-header` widened `.message-poll` past the message column
 * on a ~320px screen (WCAG 1.4.10). The text now shrinks and breaks long
 * tokens, while the vote count keeps its intrinsic width.
 *
 * Scalar/source-text assertions only - no happy-dom, no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cssRaw = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');

/** Last declaration block for one exact selector (comments stripped). */
function blockFor(selector) {
  const blocks = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector)) blocks.push(m[2]);
  }
  assert.ok(blocks.length >= 1, `missing CSS rule: ${selector}`);
  return blocks.at(-1);
}

test('poll question text can break long tokens', () => {
  assert.match(blockFor('.poll-question'), /overflow-wrap:\s*anywhere\s*;/);
});

test('poll option text can shrink and break inside the header flex row', () => {
  const block = blockFor('.poll-option-text');
  assert.match(block, /min-width:\s*0\s*;/);
  assert.match(block, /overflow-wrap:\s*anywhere\s*;/);
});

test('the vote count keeps its intrinsic width beside the option text', () => {
  assert.match(blockFor('.poll-option-count'), /flex:\s*0 0 auto\s*;/);
});
