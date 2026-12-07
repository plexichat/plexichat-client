import test from 'node:test';
import assert from 'node:assert/strict';

import { isEditableTarget } from '../../src/js/app/shortcut-guard.js';
import { isPaletteShortcut } from '../../src/js/suite/shared/command-palette.js';

// Follow-up to the shell (N1403) and feature (N1445) editable-target guards.
// The suite shell's wireCommandPalette() listener calls isPaletteShortcut() on
// EVERY document keydown and toggles the command palette on Ctrl/Cmd+K. When
// that event comes from the composer, a search field or a contenteditable
// editor, the palette steals focus and silently drops in-progress text. The
// shell file is contested, so the shared predicate that gates the live handler
// is hardened instead. Assertions stay scalar/boolean -- no DOM deep-diff.

const chord = { key: 'k', ctrlKey: true };

test('the suite palette chord still matches outside editable targets', () => {
  assert.equal(isPaletteShortcut(chord), true);
  assert.equal(isPaletteShortcut({ ...chord, target: { tagName: 'BUTTON' } }), true);
  assert.equal(isPaletteShortcut({ ...chord, target: { tagName: 'DIV' } }), true);
  assert.equal(isPaletteShortcut({ key: 'p', ctrlKey: true, target: { tagName: 'BUTTON' } }), false);
  assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, shiftKey: true }), false);
});

test('the suite palette chord is rejected for editable targets', () => {
  const input = { tagName: 'INPUT' };
  const textarea = { tagName: 'TEXTAREA' };
  const select = { tagName: 'SELECT' };
  const editable = { tagName: 'DIV', isContentEditable: true };
  const attrEditable = {
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'true' : null),
  };

  assert.equal(isEditableTarget(input), true);
  assert.equal(isEditableTarget(editable), true);

  // These are the assertions that fail before the guard is added: the chord
  // predicate used to return true regardless of where the key event came from.
  assert.equal(isPaletteShortcut({ ...chord, target: input }), false, 'INPUT target');
  assert.equal(isPaletteShortcut({ ...chord, target: textarea }), false, 'TEXTAREA target');
  assert.equal(isPaletteShortcut({ ...chord, target: select }), false, 'SELECT target');
  assert.equal(isPaletteShortcut({ ...chord, target: editable }), false, 'contenteditable target');
  assert.equal(isPaletteShortcut({ ...chord, target: attrEditable }), false, 'contenteditable attr target');
  assert.equal(isPaletteShortcut({ key: 'K', metaKey: true, target: input }), false, 'Cmd+K on INPUT');
});
