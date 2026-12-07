/**
 * Server-settings list load-error state — scalar CSS/JS-text assertions only.
 *
 * Six server-settings lists (bots, emoji, invites, webhooks, bans, audit log)
 * paint a terminal fetch failure into a bare `<div class="error">`. A bare
 * `.error` had no rule anywhere in the committed cascade, so "Failed to load
 * ..." rendered as ordinary body text beside the honest empty state with no
 * visual error cue. A scoped block in servers.css now gives those six list
 * containers themed error ink, a token-backed tint and a dashed outline as a
 * non-colour shape cue. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/servers.css'));
const variables = read('../../src/css/base/variables.css');
const extras = read('../../src/js/modules/servers/parts/server-extras.js');
const data = read('../../src/js/modules/servers/parts/server-settings-data.js');

const LIST_ERRORS = [
  ['bots', extras, 'Failed to load bots'],
  ['emoji', data, 'Failed to load emoji'],
  ['invites', data, 'Failed to load invites'],
  ['webhooks', data, 'Failed to load webhooks'],
  ['bans', data, 'Failed to load bans'],
  ['audit log', data, 'Failed to load audit log'],
];

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(source, selector) {
  const marker = `${selector} {`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
  return source.slice(open + 1, close);
}

const ERROR_RULE = '#audit-log-list > .error';

test('each loader still emits a bare .error load-failure node (non-vacuity)', () => {
  for (const [label, src, text] of LIST_ERRORS) {
    const line = src.split('\n').find((l) => l.includes(text));
    assert.ok(line, `${label}: failure feedback node must exist`);
    assert.match(line, /class="error"/, `${label}: node uses a bare .error class`);
    assert.doesNotMatch(line, /load-error|error-state/, `${label}: no pre-existing distinct state class`);
  }
});

test('the six list containers share one scoped error rule', () => {
  for (const sel of [
    '#server-bots-list > .error',
    '#server-emoji-list > .error',
    '#server-invites-list > .error',
    '#server-webhooks-list > .error',
    '#bans-list > .error',
    '#audit-log-list > .error',
  ]) {
    assert.ok(css.includes(sel), `selector present: ${sel}`);
  }
  assert.doesNotThrow(() => blockFor(css, ERROR_RULE), 'shared declaration block exists');
});

test('the load-error state gets themed ink and a non-colour shape cue', () => {
  const rule = blockFor(css, ERROR_RULE);
  assert.match(rule, /display:\s*block\s*;/, 'error node is a block');
  assert.match(rule, /padding:\s*var\(--space-md\)\s*;/, 'token padding');
  assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink');
  assert.match(rule, /border:\s*1px dashed color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed dashed error border');
  assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
  assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
  assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token font size');
  assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'token leading');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
  const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  assert.doesNotMatch(blockFor(css, ERROR_RULE), noHex, 'declarations stay theme-aware');
});

test('referenced tokens exist in the design system', () => {
  for (const token of ['--error', '--border', '--radius', '--space-md', '--text-sm', '--leading-normal']) {
    assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
  }
});

test('no global bare .error visual rule was introduced', () => {
  const bare = css.split('\n').map((s) => s.trim()).filter((s) => /^\.error\s*\{/.test(s));
  assert.deepEqual(bare, [], 'only scoped #id > .error rules exist; no global .error rule');
});
