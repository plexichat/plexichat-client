/**
 * Poll selected-option surface — token-consistency regression.
 *
 * message-parser.js emits `.poll-option-selected` (results view) and
 * `.selected` (choice checkbox / radio button) on the option the user voted
 * for. messages.css painted that selected wash with an inlined accent colour,
 * `rgb(var(--accent-rgb), 0.1)`, instead of the design-system token
 * `--surface-selected` (0.1 in dark themes, 0.12 in light themes): the selected
 * surface drifted from the token and ignored the active theme. The two
 * selected-state rules now use `var(--surface-selected)`; the accent edge and
 * hover/focus inks are untouched.
 *
 * Scalar/attribute source-text assertions only — no happy-dom, no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/features/messages.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/messages/message-parser.js');
const vars = read('../../src/css/base/variables.css');

/** Declaration blocks for one exact selector (comments stripped). */
function blocksFor(selector) {
  const blocks = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector.trim())) blocks.push(m[2]);
  }
  return blocks;
}

test('the message parser emits the selected state on poll options', () => {
  assert.match(js, /const selectedClass = isSelected \? " poll-option-selected" : "";/,
    'results view marks the voted option');
  assert.match(js, /const selectedClass = isSelected \? " selected" : "";/,
    'checkbox / radio options mark the voted option');
});

test('poll selected options bind their wash to --surface-selected', () => {
  for (const sel of ['.poll-option-selected', '.poll-option-choice.selected', '.poll-option-button.selected']) {
    const blocks = blocksFor(sel);
    assert.ok(blocks.length >= 1, `missing selected-state rule: ${sel}`);
    for (const body of blocks) {
      assert.match(body, /background:\s*var\(--surface-selected\)\s*!important\s*;/,
        `${sel} must use the selected-surface token`);
      assert.doesNotMatch(body, /rgb\(|#[0-9a-fA-F]{3,8}\b|oklch\(|color-mix\(/i,
        `${sel} must not inline an ad-hoc colour`);
    }
  }
});

test('the old inlined wash is gone from the poll selected rules', () => {
  assert.equal(css.includes('background: rgb(var(--accent-rgb), 0.1) !important;'), false,
    'the duplicated accent wash must be replaced by the token');
});

test('--surface-selected is an existing theme-aware design token', () => {
  assert.match(vars, /--surface-selected\s*:/, 'token is declared');
  assert.ok((vars.match(/--surface-selected\s*:/g) || []).length >= 2,
    'token is declared in more than one theme');
});

test('selected edge and hover surface rules remain token-backed', () => {
  for (const sel of ['.poll-option-selected', '.poll-option-button.selected']) {
    assert.match(blocksFor(sel).at(-1), /border-color:\s*var\(--accent\)\s*;/,
      `${sel} keeps its accent edge`);
  }
  assert.match(blocksFor('.poll-option-button:hover:not(:disabled)')[0],
    /background:\s*var\(--bg-hover\)\s*;/, 'hover surface is unchanged');
});
