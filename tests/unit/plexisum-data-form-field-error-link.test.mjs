/**
 * Usability regression: the PlexiSum Named Ranges and Scenarios forms reported
 * invalid input only through a toast. The offending control was never flagged,
 * had no linked message and kept focus on the Add/Capture button. Validation
 * errors that map to a field must now go through the shared form-field-errors
 * helper: aria-invalid, aria-describedby, an assertive alert, focus, and a
 * clear on correction. The toast copy stays untouched.
 *
 * Scalar/attribute assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Event = window.Event;
const toasts = [];
window.showToast = (message, type) => { toasts.push({ message, type }); };
globalThis.showToast = window.showToast;
globalThis.fetch = async () => ({
  status: 200, ok: true, headers: { get: () => null },
  json: async () => ({ items: [] }),
});

const SRC_PATH = new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url);
const src = readFileSync(SRC_PATH, 'utf8');

test('data panels route validation to the shared field-error helper', () => {
  assert.match(src, /from '\.\.\/\.\.\/\.\.\/\.\.\/app\/form-field-errors\.js'/,
    'imports the shared helper');
  assert.match(src, /flagFieldError\(offendingId, ids\.error, validated\.error\)/,
    'named-range validation flags the offending field');
  assert.match(src, /flagFieldError\(ids\.name, ids\.error, validated\.error\)/,
    'scenario name validation flags the name field');
  assert.match(src, /clearFieldError\(ids\.name, ids\.error\)/,
    'errors are cleared on a successful submit');
});

const { installDataPanels } = await import(
  '../../src/js/suite/apps/plexisum/workspace/panels-data.js?data-field-error-link'
);

function harness() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    makePanel(title) {
      const panel = document.createElement('div');
      panel.className = 'plexisum-panel';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', title);
      root.appendChild(panel);
      const body = document.createElement('div');
      body.className = 'plexisum-panel-body';
      panel.appendChild(body);
      return { panel, body };
    },
    readRangeData() { return { data: [], rowStart: 0, columnStart: 0 }; },
    saveFeature: async () => {},
    refreshNamedRanges: async () => {},
    renderNamedRangeList: () => {},
    renderScenarioList: () => {},
    setStatus: () => {},
  };
  const state = { workbookId: '1', activeSheetId: 's1', canEdit: true };
  installDataPanels({ state, root, api });
  return { root, api };
}

function click(el) {
  el.dispatchEvent(new window.Event('click', { bubbles: true }));
}
function input(el) {
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function assertLinked(panel, field, pattern, label) {
  const error = panel.querySelector('.plexisum-grant-form-error');
  assert.ok(error, `${label}: the form has an inline error region`);
  assert.equal(field.getAttribute('aria-invalid'), 'true', `${label}: offending control is flagged`);
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes(error.id), true, `${label}: the control references the inline error`);
  assert.equal(document.getElementById(error.id), error,
    `${label}: the referenced id resolves to the visible message`);
  assert.equal(error.getAttribute('role'), 'alert', `${label}: the message announces itself`);
  assert.equal(error.getAttribute('aria-live'), 'assertive', `${label}: role=alert is not downgraded`);
  assert.match(error.textContent, pattern, `${label}: the visible message is shown`);
  assert.ok(document.activeElement === field, `${label}: focus moves to the offending control`);
}

test('named-range invalid name is flagged, linked, announced and focused', async () => {
  const { root, api } = harness();
  await api.openNamedRangesPanel();
  const panel = root.querySelector('[aria-label="Named ranges"]');
  const [name] = panel.querySelectorAll('input');
  name.value = '9 bad name';
  click(panel.querySelector('button'));
  assertLinked(panel, name, /Names must start with a letter/, 'named-range name');
  assert.equal(toasts.some((t) => /Names must start with a letter/.test(t.message)), true,
    'the toast is kept for parity');
  root.remove();
});

test('named-range invalid range is linked to the range control', async () => {
  const { root, api } = harness();
  await api.openNamedRangesPanel();
  const panel = root.querySelector('[aria-label="Named ranges"]');
  const [name, range] = panel.querySelectorAll('input');
  name.value = 'Sales';
  range.value = 'not-a-range';
  click(panel.querySelector('button'));
  assertLinked(panel, range, /Range must look like/, 'named-range reference');
  assert.equal(name.hasAttribute('aria-invalid'), false,
    'the valid name is not flagged');
  root.remove();
});

test('scenario empty name is flagged and focused; correction clears the wiring', async () => {
  const { root, api } = harness();
  await api.openScenariosPanel();
  const panel = root.querySelector('[aria-label="Scenarios"]');
  const name = panel.querySelector('input');
  name.value = '   ';
  click(panel.querySelector('button'));
  assertLinked(panel, name, /Scenario name is required/, 'scenario name');

  name.value = 'Q4 forecast';
  input(name);
  assert.equal(name.hasAttribute('aria-invalid'), false, 'aria-invalid removed on correction');
  const error = panel.querySelector('.plexisum-grant-form-error');
  assert.equal((name.getAttribute('aria-describedby') || '').includes(error.id), false,
    'stale aria-describedby removed on correction');
  assert.equal(error.textContent, '', 'message cleared on correction');
  root.remove();
});
