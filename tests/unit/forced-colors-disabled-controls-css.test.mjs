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

/** Split a selector list on commas at parenthesis depth zero. */
function splitSelectors(prelude) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < prelude.length; i += 1) {
    if (prelude[i] === '(') depth += 1;
    else if (prelude[i] === ')') depth -= 1;
    else if (prelude[i] === ',' && depth === 0) {
      parts.push(prelude.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(prelude.slice(start).trim());
  return parts.filter(Boolean);
}

/**
 * Parse a stylesheet into style rules carrying their FULL at-rule context
 * (outermost first), not just the innermost block. A rule nested in
 * @supports inside @media (forced-colors: active) is still a forced-colors
 * rule, and a rule in a plain @media block is never mistaken for one.
 */
function rulesWithContext(css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const stack = [];
  let prelude = '';
  let i = 0;
  while (i < plain.length) {
    const ch = plain[i];
    if (ch === ';') { prelude = ''; i += 1; continue; }
    if (ch === '}') { stack.pop(); prelude = ''; i += 1; continue; }
    if (ch !== '{') { prelude += ch; i += 1; continue; }
    const head = prelude.trim().replace(/\s+/g, ' ');
    prelude = '';
    if (head.startsWith('@')) { stack.push(head); i += 1; continue; }
    let depth = 0;
    let close = i;
    for (; close < plain.length; close += 1) {
      if (plain[close] === '{') depth += 1;
      else if (plain[close] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    assert.equal(depth, 0, `unbalanced block for ${head}`);
    rules.push({ selectors: splitSelectors(head), context: [...stack], body: plain.slice(i + 1, close) });
    i = close + 1;
  }
  return rules;
}

const FORCED_COLORS = '@media (forced-colors: active)';
const inForcedColors = (rule) => rule.context.includes(FORCED_COLORS);

const DISABLED_SELECTORS = [
  'button:disabled', 'input:disabled', 'select:disabled', 'textarea:disabled',
  'fieldset:disabled', 'optgroup:disabled', 'option:disabled',
  '[disabled]', '[aria-disabled="true"]',
];

const rules = rulesWithContext(RESET_CSS);
const forcedRules = rules.filter(inForcedColors);
const disabledRules = forcedRules.filter(
  (rule) => rule.selectors.some((selector) => DISABLED_SELECTORS.includes(selector)),
);

test('a forced-colors block covers every disabled control type', () => {
  assert.ok(disabledRules.length > 0, 'expected forced-colors rules with :disabled selectors');
  for (const selector of DISABLED_SELECTORS) {
    assert.ok(
      forcedRules.some((rule) => rule.selectors.includes(selector)),
      `${selector} must be covered by a forced-colors rule`,
    );
  }
});

test('forced-colors maps disabled ink and boundary to GrayText', () => {
  const body = disabledRules.map((rule) => rule.body).join('\n');
  assert.match(body, /color:\s*GrayText\s*;/,
      'GrayText is the system colour for disabled text');
  assert.match(body, /border-color:\s*GrayText\s*;/,
      'a disabled boundary must also use a system colour');
  assert.doesNotMatch(body, /var\(--/,
      'author tokens are collapsed in forced-colors and cannot be relied on');
});

test('the forced-colors override does not force colours back to author values', () => {
  assert.doesNotMatch(RESET_CSS, /forced-color-adjust\s*:\s*none/,
      'forced-color-adjust: none would suppress the very system colours we rely on');
});

test('the disabled-control scan attributes rules to their full at-rule context (self-test)', () => {
  const synthetic = [
    '@media (forced-colors: active) {',
    '    /* :disabled controls keep their author ink here */',
    '    :focus-visible { outline: 2px solid CanvasText; }',
    '}',
    '@media (width <= 600px) {',
    '    button:disabled { color: var(--text-muted); }',
    '}',
    '@media (forced-colors: active) {',
    '    @media (width <= 600px) {',
    '        button:disabled { color: GrayText; }',
    '    }',
    '    [aria-disabled="true"] { border-color: GrayText; }',
    '}',
  ].join('\n');
  const parsed = rulesWithContext(synthetic).filter(inForcedColors);
  const disabled = parsed.filter((rule) =>
    rule.selectors.includes('button:disabled') || rule.selectors.includes('[aria-disabled="true"]'));

  assert.equal(parsed.filter((rule) => rule.selectors.includes('button:disabled')).length, 1,
      'the plain-@media disabled rule is not attributed to forced-colors');
  assert.equal(disabled.length, 2,
      'the nested forced-colors rule and its sibling are both found');
  assert.ok(disabled.some((rule) => rule.context.length === 2
      && rule.context[1] === '@media (width <= 600px)'),
  'a disabled rule nested in @media inside forced-colors keeps both contexts');
  assert.ok(!disabled.some((rule) => rule.body.includes('var(--text-muted)')),
      'the comment mentioning :disabled does not become a rule body');
});
