// Regression: the whiteboard binds its shortcut handler on `document` while
// toolbar fields (stroke colour / width) and the board-comment popup can hold
// focus. Typing in the comment textarea used to reach the canvas shortcuts:
// Backspace deleted the selected object, Ctrl+Z undid the drawing instead of
// the text, and Space armed pan mode mid-keystroke. The handler must defer to
// the shared editable-target guard, exactly like the shell's global shortcuts.
//
// The lifecycle API is exercised directly with plain event objects -- scalar
// assertions only, no DOM.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createLifecycle } from '../../src/js/whiteboard/lifecycle.js';

const FIELD = { tagName: 'TEXTAREA' };
const RANGE_FIELD = { tagName: 'INPUT' };
const CANVAS = { tagName: 'CANVAS' };

function setup() {
  const calls = [];
  const state = {
    closed: false,
    readOnly: false,
    editingText: null,
    selection: { kind: 'shape', id: 'shape-1' },
    spaceHeld: false,
  };
  const ctx = {
    MODAL_ID: 'wb-shortcut-test',
    PHOSPHOR_ICON: '',
    TOOLS: [],
    state,
    $: () => null,
    escapeHtmlText: (value) => String(value),
    deleteSelection: () => calls.push('delete'),
    undo: () => calls.push('undo'),
    redo: () => calls.push('redo'),
    duplicateSelection: () => calls.push('duplicate'),
    groupSelection: () => calls.push('group'),
    clearSelection: () => calls.push('clear'),
    closeWhiteboard: () => calls.push('close'),
  };
  return { calls, state, api: createLifecycle(ctx) };
}

function press(api, key, overrides = {}) {
  let prevented = false;
  api.onKeydown({
    key,
    code: '',
    ctrlKey: false,
    metaKey: false,
    target: CANVAS,
    ...overrides,
    preventDefault() { prevented = true; },
  });
  return prevented;
}

test('Backspace in a text field edits the field, never the canvas selection', () => {
  const { calls, api } = setup();
  assert.equal(press(api, 'Backspace', { target: FIELD }), false,
    'the field keeps the native Backspace');
  assert.deepEqual(calls, [], 'no canvas object was deleted');

  // Non-vacuous control: the same key on the canvas still deletes.
  assert.equal(press(api, 'Backspace'), true);
  assert.deepEqual(calls, ['delete']);
});

test('Ctrl+Z in a field is left to the field, not the canvas history', () => {
  const { calls, api } = setup();
  press(api, 'z', { ctrlKey: true, target: FIELD });
  assert.deepEqual(calls, [], 'the drawing history was not touched');

  press(api, 'z', { ctrlKey: true });
  assert.deepEqual(calls, ['undo']);
});

test('Space in a field types a space instead of arming pan mode', () => {
  const { state, api } = setup();
  press(api, ' ', { code: 'Space', target: FIELD });
  assert.equal(state.spaceHeld, false);
  assert.equal(press(api, ' ', { code: 'Space' }), false);
  assert.equal(state.spaceHeld, true, 'canvas still arms pan on Space');
});

test('range inputs and contenteditable regions count as editable too', () => {
  const { calls, state, api } = setup();
  press(api, 'Backspace', { target: RANGE_FIELD });
  press(api, 'Backspace', {
    target: { tagName: 'DIV', isContentEditable: true },
  });
  assert.deepEqual(calls, []);
  assert.equal(state.selection.kind, 'shape', 'selection untouched');
});
