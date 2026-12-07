import test from 'node:test';
import assert from 'node:assert/strict';

import { isEditableTarget } from '../../src/js/app/shortcut-guard.js';
import { isPaletteShortcut } from '../../src/js/ui/palette-core.js';

// Follow-up to N1492: the suite palette predicate was guarded, but the other
// palette implementation (ui/palette-core.js) exports the same isPaletteShortcut
// name. Its createCommandPalette() wires this predicate to a document-level
// keydown listener that calls toggle() on Ctrl/Cmd+K. Because the predicate
// ignored the event target, that global listener also fired for key events
// originating in a composer, search field or contenteditable editor, stealing
// focus and discarding in-progress text. Harden the shared predicate itself so
// every caller skips editable targets. Scalar/boolean assertions only -- no DOM
// deep-diff.

const chord = { key: 'k', ctrlKey: true };

test('ui palette chord still matches outside editable targets', () => {
  assert.equal(isPaletteShortcut(chord), true);
  assert.equal(isPaletteShortcut({ ...chord, target: { tagName: 'BUTTON' } }), true);
  assert.equal(isPaletteShortcut({ ...chord, target: { tagName: 'DIV' } }), true);
  assert.equal(isPaletteShortcut({ key: 'p', ctrlKey: true, target: { tagName: 'BUTTON' } }), false);
  assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, shiftKey: true }), false);
  assert.equal(isPaletteShortcut({ key: 'K', metaKey: true, target: { tagName: 'DIV' } }), true);
});

test('ui palette chord is rejected for editable targets', () => {
  const input = { tagName: 'INPUT' };
  const textarea = { tagName: 'TEXTAREA' };
  const select = { tagName: 'SELECT' };
  const editable = { tagName: 'DIV', isContentEditable: true };
  const attrEditable = {
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'true' : null),
  };
  const emptyAttrEditable = {
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? '' : null),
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
  assert.equal(isPaletteShortcut({ ...chord, target: emptyAttrEditable }), false, 'empty contenteditable attr target');
  assert.equal(isPaletteShortcut({ key: 'K', metaKey: true, target: input }), false, 'Cmd+K on INPUT');
});
