// A11Y regression: the PlexiScript "Debug" toolbar button opens the debugger
// overlay via runDebug() -> openDebugOverlay(). The overlay is appended to
// document.body, so focus stayed on the toolbar button and keyboard users
// could neither drive the Step/Resume/Stop controls nor the watch-expression
// field without a long Tab tour of the editor. Focus now lands on the first
// control in the overlay as soon as it opens.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PANEL = readFileSync(
  new URL('../../src/js/plexiscript/debug-panel.js', import.meta.url),
  'utf8',
);
const TOOLBAR = readFileSync(
  new URL('../../src/js/plexiscript/toolbar.js', import.meta.url),
  'utf8',
);

test('PlexiScript debug overlay is click-opened from the toolbar Debug button', () => {
  assert.ok(
    TOOLBAR.includes('debugBtn.addEventListener("click", runDebug);'),
    'toolbar wires the Debug button to runDebug',
  );
  assert.ok(
    PANEL.includes('function runDebug() {'),
    'runDebug entry point present',
  );
  assert.ok(
    PANEL.includes('openDebugOverlay();'),
    'runDebug opens the debug overlay',
  );
});

test('click-opened debug overlay moves focus into the overlay on open', () => {
  const openAt = PANEL.indexOf('function openDebugOverlay() {');
  assert.ok(openAt !== -1, 'overlay opener present');
  const nextAt = PANEL.indexOf('function renderDebugBreakpoints', openAt);
  const openBlock = PANEL.slice(openAt, nextAt !== -1 ? nextAt : openAt + 4000);
  assert.ok(
    openBlock.includes('document.body.appendChild(panel);'),
    'overlay is appended to document.body when opened',
  );
  assert.ok(
    /panel\.querySelector\('button'\)\?\.focus\?\.\(\);/.test(openBlock),
    'focus lands on the first overlay control when opened',
  );
});
