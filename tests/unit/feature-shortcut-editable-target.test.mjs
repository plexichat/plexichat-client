import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { isEditableTarget } from '../../src/js/app/shortcut-guard.js';

// Follow-up to the shell shortcut guard (N1403): the feature module's own
// document-level Ctrl/Cmd+Shift+B/S/P listener opened modals even when the key
// event came from the composer, a search field or a contenteditable editor.
// Opening those modals moved focus and silently dropped in-progress text. The
// assertions stay scalar/boolean -- no happy-dom DOM deep-diff.

test('editable targets are recognised by the shared guard', () => {
  assert.equal(isEditableTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableTarget({
    tagName: 'DIV',
    getAttribute: (name) => (name === 'contenteditable' ? 'true' : null),
  }), true);
  assert.equal(isEditableTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableTarget(null), false);
});

test('feature shortcut listener reuses the shared guard before acting', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/features/index.js', import.meta.url),
    'utf8',
  );

  assert.equal(
    /import\s*\{\s*isEditableTarget\s*\}\s*from\s*['"][^'"]*shortcut-guard\.js['"]/.test(src),
    true,
    'feature shortcuts must import isEditableTarget from shortcut-guard.js',
  );

  const start = src.indexOf("document.addEventListener('keydown'");
  assert.equal(start >= 0, true, 'feature keydown listener must exist');
  const handler = src.slice(start, start + 700);
  const guard = 'if (isEditableTarget(e.target)) return;';

  assert.equal(
    handler.includes(guard),
    true,
    'feature keydown handler must skip key events from editable targets',
  );
  assert.equal(
    handler.indexOf(guard) < handler.indexOf('showBookmarksModal'),
    true,
    'the guard must run before any feature shortcut opens a modal',
  );
});
