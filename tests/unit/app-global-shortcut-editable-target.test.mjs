import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { isEditableTarget } from '../../src/js/app/shortcut-guard.js';

// Regression: the app shell's document-level Ctrl/Cmd+K and Ctrl/Cmd+P
// handlers used to fire even when the key event came from the message
// composer, a search field or a contenteditable editor. Opening a modal there
// moved focus and silently dropped in-progress text, and the chords also
// overrode browser defaults. The guard is dependency-free so these assertions
// stay scalar/boolean -- no happy-dom DOM deep-diff.

test('isEditableTarget recognises text fields and contenteditable regions', () => {
  assert.equal(isEditableTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableTarget({ tagName: 'SELECT' }), true);
  assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableTarget({
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'true' : null),
  }), true);
  assert.equal(isEditableTarget({
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? '' : null),
  }), true);
});

test('isEditableTarget treats contenteditable="plaintext-only" as editable', () => {
  // DOM-free stub: there is no real isContentEditable to fall back on.
  // Before the explicit match this returned false, so a global shortcut
  // could steal focus from a plaintext-only editor and drop text.
  const plaintextOnly = {
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'plaintext-only' : null),
  };
  assert.equal(isEditableTarget(plaintextOnly), true);
  // Keep the inverse case honest: `false` must remain non-editable.
  assert.equal(isEditableTarget({
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'false' : null),
  }), false);
});

test('isEditableTarget leaves buttons and non-editable elements alone', () => {
  assert.equal(isEditableTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableTarget({ tagName: 'DIV' }), false);
  assert.equal(isEditableTarget(null), false);
  assert.equal(isEditableTarget(undefined), false);
});

test('shell global shortcuts guard editable targets before acting', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/app/listeners-shell.js', import.meta.url),
    'utf8',
  );
  const start = src.indexOf('// Keyboard shortcuts');
  const handler = src.slice(start, start + 900);
  assert.equal(
    /if \(isEditableTarget\(e\.target\)\) return;/.test(handler),
    true,
    'global shortcut handler must skip key events from editable targets',
  );
  assert.equal(
    handler.indexOf('if (isEditableTarget(e.target)) return;')
      < handler.indexOf('showSearchModal'),
    true,
    'the guard must run before any shortcut action opens a modal',
  );
});
