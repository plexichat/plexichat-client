// Regression: the whiteboard note popover (src/js/whiteboard/minimap-notes.js)
// moves focus into its textarea on open. Every dismissal path removed the
// focused popover node without restoring focus, dropping keyboard focus to
// <body>. Scalar/identity assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;

const { createMinimapNotes } = await import('../../src/js/whiteboard/minimap-notes.js');

function makeNotes() {
  const ctx = {
    MODAL_ID: 'wb',
    state: {
      notes: [{ id: 'n1', x: 40, y: 60, text: 'hello', author: 'You', ts: 0,
        color: '#ffd166', resolved: false }],
      view: { zoom: 1, panX: 0, panY: 0 },
      canvas: null,
    },
    $: (id) => document.getElementById(id),
    replayStrokes: () => {},
    currentUserId: () => '7',
    currentUserName: () => 'You',
    redraw: () => {},
    shapeBounds: () => ({ x: 0, y: 0, w: 0, h: 0 }),
    textBounds: () => ({ x: 0, y: 0, w: 0, h: 0 }),
    persistSnapshot: () => {},
    broadcastOp: () => {},
    nextTemplateId: () => 'x1',
    allSelectables: () => [],
  };
  return createMinimapNotes(ctx);
}

function makeTrigger() {
  const trigger = document.createElement('button');
  trigger.textContent = 'Comment';
  document.body.appendChild(trigger);
  trigger.focus();
  return trigger;
}

test('close button returns focus to the control that opened the note popover', () => {
  const trigger = makeTrigger();
  const notes = makeNotes();
  notes.openNotePopup('n1');
  const popup = document.getElementById('wb-note-popup');
  assert.ok(popup, 'note popover mounted');
  const textarea = popup.querySelector('textarea');
  assert.equal(document.activeElement === textarea, true, 'focus enters the popover textarea');
  popup.querySelector('.whiteboard-note-head .icon-btn').click();
  assert.equal(document.getElementById('wb-note-popup'), null, 'popover removed by close button');
  assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
  trigger.remove();
});

test('outside-click dismissal also returns focus to the opener', () => {
  const trigger = makeTrigger();
  const notes = makeNotes();
  notes.openNotePopup('n1');
  notes.onNotePopupOutside({ target: document.body });
  assert.equal(document.getElementById('wb-note-popup'), null, 'outside click removes popover');
  assert.equal(document.activeElement === trigger, true, 'focus returns on outside click');
  trigger.remove();
});

test('Save action returns focus to the opener', () => {
  const trigger = makeTrigger();
  const notes = makeNotes();
  notes.openNotePopup('n1');
  const popup = document.getElementById('wb-note-popup');
  popup.querySelector('.whiteboard-note-actions .btn-primary').click();
  assert.equal(document.getElementById('wb-note-popup'), null, 'Save removes popover');
  assert.equal(document.activeElement === trigger, true, 'focus returns on Save');
  trigger.remove();
});

test('a detached opener is not focused back', () => {
  const trigger = makeTrigger();
  const notes = makeNotes();
  notes.openNotePopup('n1');
  trigger.remove();
  const popup = document.getElementById('wb-note-popup');
  popup.querySelector('.whiteboard-note-head .icon-btn').click();
  assert.equal(document.getElementById('wb-note-popup'), null, 'popover removed');
  assert.equal(document.activeElement === document.body, true, 'detached opener is skipped');
});
