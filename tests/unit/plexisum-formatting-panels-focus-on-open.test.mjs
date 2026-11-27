// Accessibility regression: the PlexiSum "Format rules" and "Validation"
// toolbar buttons open hand-built role="dialog" workspace panels (NOT the
// makePanel()-based panels fixed for the Chart / Data tools buttons). These
// panels were appended to the workspace root but focus stayed on the toolbar
// trigger, so keyboard users could not reach the Close control or any rule
// field without a long Tab tour. Both now land focus on Close on open.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url),
  'utf8',
);
const SURFACE = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url),
  'utf8',
);

function panelBody(name, endMarker) {
  const start = SRC.indexOf(`async function ${name}(`);
  assert.ok(start !== -1, `${name} present`);
  const end = SRC.indexOf(endMarker, start);
  assert.ok(end > start, `${name} block bounded`);
  return SRC.slice(start, end);
}

const PANELS = [
  ['openFormatRulesPanel', 'async function toggleFreeze('],
  ['openValidationPanel', 'Object.assign(api,'],
];

test('format-rules and validation panels are click-opened dialogs with a named Close control', () => {
  assert.ok(
    SURFACE.includes("formatRulesBtn.addEventListener('click', () => void api.openFormatRulesPanel());"),
    'Format rules toolbar button opens its panel by click',
  );
  assert.ok(
    SURFACE.includes("validationBtn.addEventListener('click', () => void api.openValidationPanel());"),
    'Validation toolbar button opens its panel by click',
  );
  for (const [name, end] of PANELS) {
    const body = panelBody(name, end);
    assert.ok(body.includes("panel.setAttribute('role', 'dialog');"), `${name} is a dialog`);
    assert.ok(body.includes('root.appendChild(panel);'), `${name} appended to workspace root`);
    assert.ok(body.includes('plexisum-panel-close" aria-label="Close'), `${name} has a named Close control`);
  }
});

test('click-opened formatting panels move focus into the panel on open', () => {
  for (const [name, end] of PANELS) {
    const body = panelBody(name, end);
    assert.ok(/close\.focus\?\.\(\);/.test(body), `${name} focuses Close on open`);
    const appendAt = body.indexOf('root.appendChild(panel);');
    const focusAt = body.indexOf('close.focus?.();');
    assert.ok(appendAt !== -1 && focusAt > appendAt, `${name} applies focus after append`);
  }
});
