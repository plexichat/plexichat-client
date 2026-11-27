// A11Y regression: the PlexiSum "Share workbook", "Ranges" and "Versions"
// toolbar buttons open hand-built `plexisum-panel` dialogs appended to the
// workspace root. They are NOT built through makePanel(), so the makePanel
// focus-on-open fix did not cover them: focus stayed on the toolbar trigger
// and keyboard users could not reach the Close control or any form field
// without a long Tab tour. Each panel now focuses Close on open.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SHARING = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/panels-sharing.js', import.meta.url),
  'utf8',
);
const SURFACE = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url),
  'utf8',
);

function panelBlock(startPattern, endPattern) {
  const start = SHARING.indexOf(startPattern);
  assert.ok(start !== -1, `${startPattern} present`);
  const end = SHARING.indexOf(endPattern, start);
  assert.ok(end > start, `${endPattern} bounds ${startPattern}`);
  return SHARING.slice(start, end);
}

const SHARE = panelBlock('async function openSharePanel() {', 'function renderGrantList(body) {');
const RANGE = panelBlock('async function openRangePanel() {', 'function renderRangeList(body) {');
const VERSIONS = panelBlock('async function openVersionsPanel() {', 'async function openSharePanel() {');
const PANELS = [['Share workbook', SHARE], ['Ranges', RANGE], ['Versions', VERSIONS]];

test('PlexiSum sharing panels are click-opened hand-built dialogs', () => {
  assert.ok(
    SURFACE.includes("shareBtn.addEventListener('click', () => void api.openSharePanel());"),
    'Share button opens the share panel by click',
  );
  assert.ok(
    SURFACE.includes("lockBtn.addEventListener('click', () => void api.openRangePanel());"),
    'Ranges button opens the range panel by click',
  );
  assert.ok(
    SURFACE.includes("versionsBtn.addEventListener('click', () => void api.openVersionsPanel());"),
    'Versions button opens the versions panel by click',
  );
  for (const [name, block] of PANELS) {
    assert.ok(block.includes("panel.className = 'plexisum-panel';"), `${name}: hand-built panel (not makePanel)`);
    assert.ok(block.includes("panel.setAttribute('role', 'dialog');"), `${name}: panel is a dialog`);
    assert.ok(block.includes('class="icon-btn plexisum-panel-close" aria-label="Close"'), `${name}: named Close control`);
    assert.ok(block.includes('root.appendChild(panel);'), `${name}: panel appended to workspace root`);
  }
});

test('click-opened sharing panels focus Close on open', () => {
  for (const [name, block] of PANELS) {
    const appendAt = block.indexOf('root.appendChild(panel);');
    const focusAt = block.indexOf('close.focus?.();');
    assert.ok(focusAt !== -1, `${name}: focuses Close on open`);
    assert.ok(focusAt > appendAt, `${name}: focus applied after the panel is appended`);
  }
});
