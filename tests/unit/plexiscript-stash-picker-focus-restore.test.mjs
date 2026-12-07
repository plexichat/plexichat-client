// Regression: the PlexiScript "Open from PlexiStash" picker is mounted at the
// end of <body> with focusable header/row buttons. Dismissing it via the close
// button (or by activating a Stash row) removed the focused node and dropped
// keyboard focus to <body> with no restoration to the toolbar control that
// opened it. Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;

const { createProjectFiles } = await import('../../src/js/plexiscript/project-files.js');

const ITEMS = [{
  item_type: 'file',
  media_object_id: 'stash-1',
  title: 'notes.txt',
  metadata: { content_type: 'text/plain' },
}];

function makePicker() {
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: { files: [], activeFileId: null, dirty: false },
    $: (id) => document.getElementById(id),
  };
  return createProjectFiles(ctx);
}

function withTrigger() {
  const trigger = document.createElement('button');
  trigger.className = 'plexiscript-open-stash';
  document.body.appendChild(trigger);
  trigger.focus();
  return trigger;
}

test('close button dismisses the Stash picker and restores focus to its opener', () => {
  const trigger = withTrigger();
  const files = makePicker();
  files.openStashPicker(ITEMS);
  const panel = document.getElementById('plexiscript-stash-picker');
  assert.ok(panel, 'picker panel is mounted');
  const closeBtn = panel.querySelector('.icon-btn');
  closeBtn.focus();
  assert.equal(document.activeElement === closeBtn, true, 'close button holds focus before dismissal');

  closeBtn.click();

  assert.equal(document.getElementById('plexiscript-stash-picker'), null, 'picker node is removed');
  assert.equal(document.activeElement === trigger, true, 'focus returns to the opening control');
  trigger.remove();
});

test('re-open from inside the picker keeps the original opener', () => {
  const trigger = withTrigger();
  const files = makePicker();
  files.openStashPicker(ITEMS);
  const closeBtn = document.querySelector('#plexiscript-stash-picker .icon-btn');
  closeBtn.focus();
  files.openStashPicker(ITEMS);
  const nextClose = document.querySelector('#plexiscript-stash-picker .icon-btn');
  assert.ok(nextClose, 're-opened picker has a close button');
  nextClose.focus();
  nextClose.click();
  assert.equal(document.getElementById('plexiscript-stash-picker'), null, 're-opened picker is dismissed');
  assert.equal(document.activeElement === trigger, true, 'focus still returns to the original opener');
  trigger.remove();
});

test('no restoration when the opener is no longer connected', () => {
  const trigger = withTrigger();
  const files = makePicker();
  files.openStashPicker(ITEMS);
  trigger.remove();
  const closeBtn = document.querySelector('#plexiscript-stash-picker .icon-btn');
  closeBtn.focus();
  closeBtn.click();
  assert.equal(document.getElementById('plexiscript-stash-picker'), null, 'picker still closes');
  assert.equal(document.activeElement !== trigger, true, 'detached opener is not focused');
});

test('picker exposes focusable Stash rows', () => {
  const trigger = withTrigger();
  const files = makePicker();
  files.openStashPicker(ITEMS);
  const rows = document.querySelectorAll('#plexiscript-stash-picker .plexiscript-stash-row');
  assert.equal(rows.length, 1, 'one Stash row rendered');
  assert.equal(rows[0].tagName, 'BUTTON', 'rows are focusable buttons');
  files.closeStashPicker();
  trigger.remove();
});
