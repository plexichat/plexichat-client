// A11y: openDebugOverlay() in the PlexiScript debug workbench mounts four
// height-bounded scroll viewports -- Breakpoints, Call stack, Locals and the
// Source <pre>. Off-screen rows / source lines are reachable only by scrolling,
// so each container must be keyboard-focusable and expose region semantics
// plus an accessible name. Scalar/attribute assertions only; no happy-dom
// DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/plexiscript/debug-panel.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/plexiscript.css', import.meta.url);

const VIEWPORTS = [
  { tag: 'div', cls: 'plexiscript-debug-bps', label: 'Breakpoints' },
  { tag: 'div', cls: 'plexiscript-debug-stack', label: 'Call stack' },
  { tag: 'div', cls: 'plexiscript-debug-vars', label: 'Locals' },
  { tag: 'pre', cls: 'plexiscript-debug-code', label: 'Debug source' },
];

test('debug workbench scroll viewports are keyboard focusable and named', async () => {
  const source = await readFile(JS_PATH, 'utf8');
  for (const { tag, cls, label } of VIEWPORTS) {
    const re = new RegExp('<' + tag + ' class="' + cls + '"([^>]*)>');
    const match = source.match(re);
    assert.ok(match, cls + ' must be created in the debug overlay');
    const attrs = match[1];
    assert.match(attrs, /tabindex="0"/, cls + ' must be in the Tab order');
    assert.match(attrs, /role="region"/, cls + ' must expose region semantics');
    assert.match(
      attrs,
      new RegExp('aria-label="' + label + '"'),
      cls + ' must have an accessible name',
    );
  }
});

test('debug viewports remain real height-bounded scroll viewports', async () => {
  const css = await readFile(CSS_PATH, 'utf8');
  const columns = css.match(/\.plexiscript-debug-bps,\s*\.plexiscript-debug-stack,\s*\.plexiscript-debug-vars\s*\{[^}]*\}/);
  assert.ok(columns, 'the three debug columns must share a scroll rule');
  assert.match(columns[0], /max-height:\s*120px/, 'columns must stay height-bounded');
  assert.match(columns[0], /overflow:\s*auto/, 'columns must stay scrollable');
  const code = css.match(/\.plexiscript-debug-code\s*\{[^}]*\}/);
  assert.ok(code, 'the debug source pre must exist');
  assert.match(code[0], /overflow:\s*auto/, 'source pre must stay scrollable');
});
