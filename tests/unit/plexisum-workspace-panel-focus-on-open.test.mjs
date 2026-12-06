// A11Y regression: PlexiSum workspace panels (Chart wizard, Data tools,
// Named ranges, Goal Seek, ...) are opened by toolbar buttons through the
// shared makePanel() helper. The panel was appended to the workspace root but
// focus stayed on the toolbar trigger, so keyboard users could not reach the
// panel's Close control or any of its form fields without a long Tab tour.
// makePanel() now lands focus on the Close control as soon as a panel opens.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const FEATURES = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/panels-features.js', import.meta.url),
  'utf8',
);
const SURFACE = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url),
  'utf8',
);

function makePanelBlock() {
  const start = FEATURES.indexOf('function makePanel(title) {');
  assert.ok(start !== -1, 'makePanel helper present');
  const end = FEATURES.indexOf('Object.assign(api, { openChartPanel', start);
  assert.ok(end !== -1, 'makePanel block terminator present');
  return FEATURES.slice(start, end);
}

test('PlexiSum workspace panels are click-opened from toolbar buttons', () => {
  assert.ok(
    SURFACE.includes("chartBtn.addEventListener('click', () => void api.openChartPanel());"),
    'Chart toolbar button opens a panel by click',
  );
  assert.ok(
    SURFACE.includes("dataBtn.addEventListener('click', () => void api.openDataHubPanel());"),
    'Data tools toolbar button opens a panel by click',
  );
  const block = makePanelBlock();
  assert.ok(block.includes("panel.setAttribute('role', 'dialog');"), 'panel is a dialog');
  assert.ok(block.includes('root.appendChild(panel);'), 'panel is appended to the workspace root');
  assert.ok(block.includes("close.setAttribute('aria-label', 'Close');"), 'panel has a named Close control');
});

test('click-opened PlexiSum workspace panel moves focus into the panel on open', () => {
  const block = makePanelBlock();
  assert.ok(
    /close\.focus\?\.\(\);/.test(block),
    'focus lands on the panel Close control when the panel opens',
  );
  const appendAt = block.indexOf('root.appendChild(panel);');
  const focusAt = block.indexOf('close.focus?.();');
  assert.ok(appendAt !== -1 && focusAt > appendAt, 'focus is applied after the panel is appended');
});
