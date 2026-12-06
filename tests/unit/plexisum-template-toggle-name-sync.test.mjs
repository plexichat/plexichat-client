// WCAG 4.1.2 regression for the PlexiSum workbook "Save as template" toggle.
// The toolbar button is a retained node whose glyph, visible text and title
// flip on toggle, but a static aria-label ("Toggle template") kept winning as
// the accessible name and no pressed state was exposed. The fix routes every
// state-bearing attribute through one helper used by the creation, post-load
// refresh and toggle paths. Scalar/attribute assertions only -- no happy-dom
// DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  setTemplateButtonState,
  templateButtonState,
} from '../../src/js/suite/apps/plexisum/workspace/template-aria.js';

const surfaceSrc = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url), 'utf8',
);
const workspaceSrc = readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace.js', import.meta.url), 'utf8',
);

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('templateButtonState derives text, name and pressed from one flag', () => {
  const idle = templateButtonState(false);
  assert.equal(idle.active, false);
  assert.equal(idle.text, ' Save as template');
  assert.equal(idle.label, 'Mark this workbook as a reusable template');
  assert.equal(idle.pressed, 'false');

  const active = templateButtonState(true);
  assert.equal(active.active, true);
  assert.equal(active.text, ' Template');
  assert.equal(active.label, 'Unmark this workbook as a template');
  assert.equal(active.pressed, 'true');
});

test('setTemplateButtonState writes name, pressed and tooltip together', () => {
  const b = mockButton();
  assert.equal(setTemplateButtonState(b, false), 'Mark this workbook as a reusable template');
  assert.equal(b.attrs['aria-label'], 'Mark this workbook as a reusable template');
  assert.equal(b.attrs['aria-pressed'], 'false');
  assert.equal(b.title, 'Mark this workbook as a reusable template');

  assert.equal(setTemplateButtonState(b, true), 'Unmark this workbook as a template');
  assert.equal(b.attrs['aria-label'], 'Unmark this workbook as a template');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(b.title, 'Unmark this workbook as a template');
});

test('setTemplateButtonState tolerates a missing button', () => {
  assert.equal(setTemplateButtonState(null, true), 'Unmark this workbook as a template');
  assert.equal(setTemplateButtonState(undefined, false), 'Mark this workbook as a reusable template');
});

test('no stale static name can survive a state transition', () => {
  assert.equal(surfaceSrc.includes("templateBtn.setAttribute('aria-label', 'Toggle template');"), false,
    'the static accessible name must be gone');
  assert.equal(surfaceSrc.includes("import { setTemplateButtonState, templateButtonState } from './template-aria.js';"), true,
    'the sync helper is imported at the retained-node surface');
});

test('one sync helper owns every template-toggle state path', () => {
  const updateBlock = surfaceSrc.slice(
    surfaceSrc.indexOf('function updateTemplateButton()'),
    surfaceSrc.indexOf('async function toggleTemplate()'),
  );
  assert.equal(updateBlock.includes('templateButtonState(state.isTemplate)'), true);
  assert.equal(updateBlock.includes('setTemplateButtonState(templateBtn, state.isTemplate);'), true);

  // Creation path seeds the same helper (no empty/unlabelled retained node).
  const createBlock = surfaceSrc.slice(
    surfaceSrc.indexOf('const templateBtn = document.createElement'),
    surfaceSrc.indexOf('function updateTemplateButton()'),
  );
  assert.equal(createBlock.includes('updateTemplateButton();'), true,
    'creation path seeds state through the shared helper');
  assert.equal(createBlock.includes("setAttribute('aria-label'"), false,
    'no independent label write outside the helper');

  // Toggle path and post-load refresh both call the same update helper.
  const toggleBlock = surfaceSrc.slice(surfaceSrc.indexOf('async function toggleTemplate()'));
  assert.equal(toggleBlock.includes('state.isTemplate = result.is_template === true;'), true);
  assert.equal(toggleBlock.includes('updateTemplateButton();'), true);
  assert.equal(workspaceSrc.includes('api.updateTemplateButton();'), true,
    'post-load refresh goes through the same helper');
});
