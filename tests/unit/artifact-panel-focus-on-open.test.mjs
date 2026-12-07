// A11Y regression: ArtifactPanel is the hand-built, body-appended dialog shell
// used by the floating whiteboard / PlexiScript / PlexiScribe editors. It is
// opened by a click (artifact card or Suite "open in window") but carried no
// focus-on-open, so focus stayed on the trigger and keyboard users could not
// reach the dialog's controls or its Close button without a long Tab tour.
// openPanel() now lands focus on the named Close control for floating panels.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PANEL = readFileSync(
  new URL('../../src/js/artifact-panel.js', import.meta.url),
  'utf8',
);
const SCRIPT = readFileSync(
  new URL('../../src/js/plexiscript.js', import.meta.url),
  'utf8',
);
const BOARD = readFileSync(
  new URL('../../src/js/whiteboard/open-close.js', import.meta.url),
  'utf8',
);

function functionBlock(src, startPattern, endPattern) {
  const start = src.indexOf(startPattern);
  assert.ok(start !== -1, `${startPattern} present`);
  const end = src.indexOf(endPattern, start);
  assert.ok(end > start, `${endPattern} bounds ${startPattern}`);
  return src.slice(start, end);
}

const OPEN = functionBlock(PANEL, 'function openPanel(panelId) {', 'function closePanel(panelId) {');

test('ArtifactPanel is a click-opened hand-built dialog', () => {
  assert.ok(PANEL.includes('panel.setAttribute("role", "dialog");'), 'panel is a dialog');
  assert.ok(
    PANEL.includes('panel.setAttribute("aria-modal", embedded ? "false" : "true");'),
    'floating panel is a modal dialog',
  );
  assert.ok(
    PANEL.includes('class="artifact-panel-btn artifact-panel-close" data-action="close"'),
    'panel exposes a Close control',
  );
  assert.ok(PANEL.includes('aria-label="Close"'), 'Close control has an accessible name');
  assert.ok(PANEL.includes('document.body.appendChild(panel);'), 'dialog appended to document.body');
  assert.ok(SCRIPT.includes('window.ArtifactPanel.openPanel(MODAL_ID);'), 'PlexiScript opens this dialog');
  assert.ok(BOARD.includes('window.ArtifactPanel.openPanel(MODAL_ID);'), 'Whiteboard opens this dialog');
});

test('openPanel moves focus to Close for floating dialogs', () => {
  assert.ok(OPEN.includes('record.element.classList.remove("hidden");'), 'panel revealed on open');
  const revealAt = OPEN.indexOf('record.element.classList.remove("hidden");');
  const focusAt = OPEN.indexOf('closeBtn.focus();');
  assert.ok(focusAt !== -1, 'openPanel focuses the Close control');
  assert.ok(focusAt > revealAt, 'focus applied after the panel is revealed');
  assert.ok(OPEN.includes('if (!record.embedded)'), 'embedded panels keep host focus model');
  assert.ok(OPEN.includes('querySelector(".artifact-panel-close")'), 'targets the named Close control');
});
