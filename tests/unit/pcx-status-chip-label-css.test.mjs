/**
 * Status-chip label — scalar CSS-text assertions only (no happy-dom diff).
 *
 * createStatusChip() (src/js/ui/status-chip.js) renders a tone dot plus a
 * `.pcx-status-chip-label` text span. The root and dot had themed rules, but
 * the label had none anywhere in the committed tree: multi-word labels
 * ("Sync failed", custom overrides) wrapped inside the inline-flex pill and
 * pushed the tone dot off the single-line chip. states.css now keeps the label
 * on one line, inheriting the chip's token-backed typography and tone ink,
 * with an ellipsis fallback for long custom labels.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/states.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/ui/status-chip.js');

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

test('status chip JS emits a dedicated label span (non-vacuity)', () => {
  assert.match(js, /text\.className = 'pcx-status-chip-label'/, 'label is its own classed span');
  assert.match(js, /root\.className = 'pcx-status-chip'/, 'chip root keeps its class');
  assert.match(js, /dot\.className = 'pcx-status-chip-dot'/, 'tone dot keeps its class');
  assert.match(js, /'sync-failed': 'Sync failed'/, 'a real multi-word label exists');
});

test('chip root and dot keep their themed rules', () => {
  assert.match(blockFor('.pcx-status-chip'), /display:\s*inline-flex\s*;/);
  assert.match(blockFor('.pcx-status-chip'), /font-size:\s*var\(--text-xs\)\s*;/);
  assert.match(blockFor('.pcx-status-chip-dot'), /background:\s*currentcolor\s*;/);
});

test('the label rule keeps the pill on one line', () => {
  const rule = blockFor('.pcx-status-chip-label');
  assert.match(rule, /white-space:\s*nowrap\s*;/, 'multi-word labels cannot wrap');
  assert.match(rule, /color:\s*inherit\s*;/, 'label inherits the tone ink from the chip modifier');
  assert.match(rule, /min-width:\s*0\s*;/, 'allow the flex item to shrink');
  assert.match(rule, /overflow:\s*hidden\s*;/, 'clip an overlong custom label');
  assert.match(rule, /text-overflow:\s*ellipsis\s*;/, 'ellipsis fallback for long labels');
});

test('label rule introduces no hard-coded colours', () => {
  assert.doesNotMatch(blockFor('.pcx-status-chip-label'), /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/,
    'label ink stays inherited/themed');
});

test('referenced typography token exists in the design system', () => {
  assert.match(variables, /--text-xs:/, 'chip font-size token must exist');
});
