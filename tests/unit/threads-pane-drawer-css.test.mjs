/**
 * Threads pane / thread detail drawer chrome — scalar CSS/JS text assertions only.
 *
 * showThreadsPane()/openThread() in src/js/features/thread.js mount
 * `<aside class="threads-pane">` / `<aside class="thread-drawer">` into
 * `.app-container` and toggle `.open` to show/hide them. None of those panel
 * classes — nor their header/list/messages/form/action-bar children — had a
 * rule anywhere in the committed cascade, and no `.open` state existed, so
 * the JS show/hide toggle was a no-op. The fix gives them a fixed, token-styled
 * right-hand panel with an explicit hidden/open state. Reply-row and
 * load-error styling are deliberately not touched here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/thread.js');
const css = strip(read('../../src/css/features/channels.css'));
const variables = read('../../src/css/base/variables.css');

const PANEL_CLASSES = [
  'threads-pane', 'threads-pane-header', 'threads-list', 'threads-pane-footer',
  'thread-drawer', 'thread-drawer-header', 'thread-messages', 'thread-form',
  'thread-actions-bar',
];

/** Declaration block of the rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
  const start = css.indexOf(needle);
  assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
  return css.slice(open + 1, close);
}

test('thread panels emit every chrome class (non-vacuity)', () => {
  const emitted = [
    "pane.className = 'threads-pane'", "drawer.className='thread-drawer'",
    'threads-pane-header', 'threads-list', 'threads-pane-footer',
    'thread-drawer-header', 'thread-messages', 'thread-form', 'thread-actions-bar',
  ];
  for (const token of emitted) {
    assert.ok(js.includes(token), `thread.js emits ${token}`);
  }
  assert.match(js, /\.classList\.add\('open'\)/, 'panels are toggled via .open');
});

test('every emitted panel class has a CSS rule', () => {
  for (const c of PANEL_CLASSES) {
    assert.ok(css.includes(`.${c},`) || css.includes(`.${c} {`), `.${c} must have a CSS rule`);
  }
});

test('panels are hidden by default and shown via the .open state', () => {
  const base = blockStartingWith('.threads-pane, .thread-drawer');
  assert.match(base, /position:\s*fixed\s*;/);
  assert.match(base, /display:\s*none\s*;/, 'hidden until opened');
  assert.match(base, /flex-direction:\s*column\s*;/);
  assert.match(base, /z-index:\s*var\(--z-sidebar\)\s*;/);
  const open = blockStartingWith('.threads-pane.open, .thread-drawer.open');
  assert.match(open, /display:\s*flex\s*;/, '.open reveals the panel');
});

test('panel headers, list bodies and footers have token-backed chrome', () => {
  const head = blockStartingWith('.threads-pane-header, .thread-drawer-header');
  assert.match(head, /align-items:\s*center\s*;/);
  assert.match(head, /border-bottom:\s*1px solid var\(--border\)\s*;/);
  assert.match(head, /padding:\s*var\(--space-3\)\s+var\(--space-4\)\s*;/);
  const body = blockStartingWith('.threads-list, .thread-messages');
  assert.match(body, /flex:\s*1 1 auto\s*;/);
  assert.match(body, /overflow-y:\s*auto\s*;/);
  const foot = blockStartingWith('.threads-pane-footer, .thread-actions-bar');
  assert.match(foot, /flex-wrap:\s*wrap\s*;/);
  assert.match(foot, /border-top:\s*1px solid var\(--border\)\s*;/);
  assert.match(blockStartingWith('.thread-form'), /border-top:\s*1px solid var\(--border\)\s*;/);
});

test('panel rules use only theme tokens (no hard-coded colours)', () => {
  const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  for (const needle of [
    '.threads-pane, .thread-drawer',
    '.threads-pane.open, .thread-drawer.open',
    '.threads-pane-header, .thread-drawer-header',
    '.threads-list, .thread-messages',
    '.threads-pane-footer, .thread-actions-bar',
    '.thread-form {',
  ]) {
    assert.doesNotMatch(blockStartingWith(needle), noHex, needle);
  }
});

test('referenced tokens exist in the design system', () => {
  for (const token of [
    '--z-sidebar', '--bg-secondary', '--border', '--shadow-lg',
    '--text-primary', '--text-sm', '--weight-semibold',
    '--space-2', '--space-3', '--space-4',
  ]) {
    assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
  }
});
