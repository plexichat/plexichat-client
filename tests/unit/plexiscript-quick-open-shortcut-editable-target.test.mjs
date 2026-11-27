import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { isEditableTarget } from '../../src/js/app/shortcut-guard.js';
import { isQuickOpenShortcut } from '../../src/js/plexiscript/quick-open-palette.js';

// The PlexiScript quick-open palette binds a document-level Ctrl/Cmd+P chord
// that calls open(), which creates a search input and focuses it. When the key
// event came from the composer, a search field or a contenteditable editor,
// the palette stole focus and silently dropped in-progress text. All
// assertions below are scalar/boolean or attribute checks -- no DOM deep-diff.

const chord = { key: 'p', ctrlKey: true };

test('quick-open chord still matches outside editable targets', () => {
  assert.equal(isQuickOpenShortcut(chord), true);
  assert.equal(isQuickOpenShortcut({ ...chord, target: { tagName: 'BUTTON' } }), true);
  assert.equal(isQuickOpenShortcut({ ...chord, target: { tagName: 'DIV' } }), true);
  assert.equal(isQuickOpenShortcut({ key: 'p', metaKey: true, target: { tagName: 'DIV' } }), true);
  // Chord semantics are unchanged: wrong key / no modifier still do not match.
  assert.equal(isQuickOpenShortcut({ key: 'k', ctrlKey: true, target: { tagName: 'BUTTON' } }), false);
  assert.equal(isQuickOpenShortcut({ key: 'p', target: { tagName: 'BUTTON' } }), false);
});

test('quick-open chord is rejected for editable targets', () => {
  const input = { tagName: 'INPUT' };
  const textarea = { tagName: 'TEXTAREA' };
  const select = { tagName: 'SELECT' };
  const editable = { tagName: 'DIV', isContentEditable: true };
  const attrEditable = {
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'true' : null),
  };
  const plaintextOnly = {
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'plaintext-only' : null),
  };

  assert.equal(isEditableTarget(input), true);
  assert.equal(isEditableTarget(editable), true);

  // These assertions fail before the guard: the chord used to match every
  // document keydown regardless of where the event originated.
  assert.equal(isQuickOpenShortcut({ ...chord, target: input }), false, 'INPUT target');
  assert.equal(isQuickOpenShortcut({ ...chord, target: textarea }), false, 'TEXTAREA target');
  assert.equal(isQuickOpenShortcut({ ...chord, target: select }), false, 'SELECT target');
  assert.equal(isQuickOpenShortcut({ ...chord, target: editable }), false, 'contenteditable target');
  assert.equal(isQuickOpenShortcut({ ...chord, target: attrEditable }), false, 'contenteditable attr target');
  assert.equal(isQuickOpenShortcut({ ...chord, target: plaintextOnly }), false, 'plaintext-only target');
  assert.equal(isQuickOpenShortcut({ key: 'P', metaKey: true, target: input }), false, 'Cmd+P on INPUT');
});

test('global keydown handler gates on the guard before opening the palette', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscript/quick-open-palette.js', import.meta.url),
    'utf8',
  );

  assert.equal(
    /import\s*\{\s*isEditableTarget\s*\}\s*from\s*['"][^'"]*shortcut-guard\.js['"]/.test(src),
    true,
    'quick-open palette must import isEditableTarget from shortcut-guard.js',
  );

  const start = src.indexOf('globalKeyHandler = function (e)');
  assert.equal(start >= 0, true, 'global keydown handler must exist');
  const handler = src.slice(start, start + 300);
  const guard = 'if (!isQuickOpenShortcut(e)) return;';
  assert.equal(handler.includes(guard), true, 'handler must gate on the guarded predicate');
  assert.equal(
    handler.indexOf(guard) < handler.indexOf('open();'),
    true,
    'the guard must run before open() moves focus',
  );
});
