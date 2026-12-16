// A11Y: the whiteboard Templates toggle (toggleTemplates in
// whiteboard/templates.js) opens a role="menu" picker panel with a stable
// id (whiteboard-modal-templates), but the trigger button shipped with no
// aria-haspopup, no aria-expanded, and no aria-controls naming that whole
// menu. Same shape as the artifacts create-menu fix (5c5db46d) and the
// PlexiStash card-menu fix (3ae54d72). The panel node is removed on close,
// so aria-controls is painted on open and removed on every close path
// (toggle re-click, Escape, outside click, item activation) instead of
// dangling at a missing id; aria-haspopup stays painted from the markup.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;

const { createTemplatesUi } = await import('../../src/js/whiteboard/templates.js');

const MODAL_ID = 'whiteboard-modal';
const PANEL_ID = `${MODAL_ID}-templates`;

function setup(triggerSuffix = 'templates-btn') {
  document.body.innerHTML =
    `<button id="${MODAL_ID}-${triggerSuffix}" aria-haspopup="menu" aria-expanded="false">Templates</button>`;
  const state = {
    templatesOpen: false,
    shapes: [],
    textElements: [],
    color: '#e6e6e6',
    canvas: null,
    readOnly: false,
    dirty: false,
    artifactId: 'a1',
  };
  const ui = createTemplatesUi({
    MODAL_ID,
    state,
    $: (id) => document.getElementById(id),
    replayStrokes: () => {},
    currentUserId: () => 'u1',
    persistSnapshot: () => {},
  });
  return { ui, trigger: document.getElementById(`${MODAL_ID}-${triggerSuffix}`) };
}

function assertClosedNoStaleControls(trigger, label) {
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', `${label}: collapsed`);
  assert.equal(trigger.getAttribute('aria-haspopup'), 'menu', `${label}: still announces a menu popup`);
  assert.equal(trigger.getAttribute('aria-controls'), null, `${label}: no stale aria-controls to a removed panel`);
  assert.equal(document.getElementById(PANEL_ID), null, `${label}: panel removed`);
}

test('templates toggle names the whole menu on open, with no stale reference while closed', () => {
  const { ui, trigger } = setup();
  assert.equal(trigger.getAttribute('aria-haspopup'), 'menu');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(trigger.getAttribute('aria-controls'), null, 'no aria-controls before the panel exists');

  ui.toggleTemplates();
  const panel = document.getElementById(PANEL_ID);
  assert.ok(panel, 'panel rendered on toggle');
  assert.equal(panel.getAttribute('role'), 'menu');
  assert.equal(trigger.getAttribute('aria-controls'), panel.id, 'aria-controls names the whole menu');
  assert.equal(trigger.getAttribute('aria-controls'), PANEL_ID);
  assert.equal(trigger.getAttribute('aria-controls').trim().split(/\s+/).length, 1, 'exactly one controlled target');
  assert.equal(document.getElementById(trigger.getAttribute('aria-controls')) === panel, true,
    'aria-controls resolves to the menu element');
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(trigger.getAttribute('aria-haspopup'), 'menu');
});

test('toggle re-click clears aria-controls with aria-expanded', () => {
  const { ui, trigger } = setup();
  ui.toggleTemplates();
  ui.toggleTemplates();
  assertClosedNoStaleControls(trigger, 'toggle re-click');
});

test('Escape clears aria-controls with aria-expanded', () => {
  const { ui, trigger } = setup();
  ui.toggleTemplates();
  const panel = document.getElementById(PANEL_ID);
  panel.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assertClosedNoStaleControls(trigger, 'Escape');
});

test('outside click clears aria-controls with aria-expanded', async () => {
  const { ui, trigger } = setup();
  ui.toggleTemplates();
  assert.equal(trigger.getAttribute('aria-controls'), PANEL_ID);
  // The outside-click listener is armed on a zero timer after open.
  await new Promise((resolve) => setTimeout(resolve, 10));
  document.body.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assertClosedNoStaleControls(trigger, 'outside click');
});

test('menuitem activation clears aria-controls with aria-expanded', () => {
  const { ui, trigger } = setup();
  ui.toggleTemplates();
  const firstItem = document.querySelector(`#${PANEL_ID} [role="menuitem"]`);
  assert.ok(firstItem, 'menuitems rendered');
  firstItem.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assertClosedNoStaleControls(trigger, 'item activation');
});

test('the standalone (-std) trigger variant is synced the same way', () => {
  const { ui, trigger } = setup('templates-btn-std');
  ui.toggleTemplates();
  assert.ok(document.getElementById(PANEL_ID), 'panel rendered for the -std trigger');
  assert.equal(trigger.getAttribute('aria-controls'), PANEL_ID);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  ui.toggleTemplates();
  assertClosedNoStaleControls(trigger, '-std toggle re-click');
});

test('trigger markup ships the popup affordance from first paint', () => {
  const lifecycle = readFileSync(new URL('../../src/js/whiteboard/lifecycle.js', import.meta.url), 'utf8');
  const openClose = readFileSync(new URL('../../src/js/whiteboard/open-close.js', import.meta.url), 'utf8');
  const modalMarkup = `aria-label="Templates" aria-haspopup="menu" aria-expanded="false"`;
  assert.equal(lifecycle.includes(`'-templates-btn" class="whiteboard-tool-btn" title="Templates" ${modalMarkup}`), true,
    'modal templates buttons ship haspopup/expanded');
  assert.equal(openClose.includes(`'-templates-btn-std" class="whiteboard-tool-btn" title="Templates" ${modalMarkup}`), true,
    'standalone templates button ships haspopup/expanded');
});
