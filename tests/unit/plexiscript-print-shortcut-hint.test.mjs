import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const toolbar = fs.readFileSync(
  new URL('../../src/js/plexiscript/toolbar.js', import.meta.url),
  'utf8',
);
const host = fs.readFileSync(
  new URL('../../src/js/plexiscript.js', import.meta.url),
  'utf8',
);

// Ctrl+P is bound to Quick Open (and preventDefault-ed) in plexiscript.js, so
// a "Print (Ctrl+P)" tooltip/aria-label is a stale, misleading keyboard hint.
// This is a scalar/attribute-level regression check: no happy-dom DOM diffing.

test('Ctrl+P opens Quick Open, not Print', () => {
  const onKeydown = host.slice(host.indexOf('view.dom.addEventListener("keydown"'));
  assert.equal(/\(e\.ctrlKey \|\| e\.metaKey\) && e\.key === "p"/.test(onKeydown), true);
  assert.equal(/openQuickOpen\(\)/.test(onKeydown), true);
});

test('Print control has no Ctrl+P hint', () => {
  const match = toolbar.match(/id="' \+ MODAL_ID \+ '-print"[^>]*>/);
  assert.equal(match !== null, true, 'Print button markup present');
  assert.equal(/Ctrl\+P/.test(match[0]), false, 'Print must not advertise Ctrl+P');
  assert.equal(/title="Print"/.test(match[0]), true);
  assert.equal(/aria-label="Print"/.test(match[0]), true);
});

test('Quick Open control advertises the Ctrl+P shortcut', () => {
  const match = toolbar.match(/id="' \+ MODAL_ID \+ '-quick-open"[^>]*>/);
  assert.equal(match !== null, true, 'Quick Open button markup present');
  assert.equal(/Ctrl\+P/.test(match[0]), true);
});
