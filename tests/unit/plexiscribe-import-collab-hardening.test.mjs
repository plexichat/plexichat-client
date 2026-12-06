import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// collaboration.js needs a DOM when it renders remote full-content syncs.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const {
  sanitizeBlocks,
  sanitizeMarks,
  MAX_IMPORT_BLOCKS,
  MAX_MARKS_PER_BLOCK,
} = await import('../../src/js/plexiscribe/document.js');
const { handleRemoteSync, MAX_SYNC_BLOCKS } =
  await import('../../src/js/plexiscribe/collaboration.js');

function editorWith() {
  const editor = document.createElement('div');
  editor.className = 'plexiscribe-editor';
  document.body.appendChild(editor);
  return editor;
}

// findEditorElement() prefers an editor inside the modal; assert on the node
// it actually writes to so these tests are immune to other files' DOM state.
function targetEditor() {
  const modal = document.getElementById('plexiscribe-modal');
  return (modal && modal.querySelector('.plexiscribe-editor')) ||
    document.querySelector('.plexiscribe-editor');
}

// --- Unbounded imported data ------------------------------------------------

test('sanitizeBlocks caps the number of imported blocks', () => {
  const injected = Array.from({ length: MAX_IMPORT_BLOCKS + 50 }, () => ({
    type: 'paragraph', content: 'x', styles: {}, marks: [],
  }));
  assert.equal(sanitizeBlocks(injected).length, MAX_IMPORT_BLOCKS);
});

test('sanitizeMarks caps the number of marks on a single block', () => {
  const marks = Array.from({ length: MAX_MARKS_PER_BLOCK + 50 }, () => ({
    start: 0, end: 1, key: 'bold', value: true,
  }));
  assert.equal(sanitizeMarks(marks).length, MAX_MARKS_PER_BLOCK);
});

// --- Remote full-content sync (CSS injection + unbounded DOM) ---------------

test('remote block sync applies only allowlisted, sanitized styles', () => {
  editorWith();
  const ok = handleRemoteSync({
    blocks: [{
      type: 'paragraph',
      content: 'hello',
      styles: {
        cssText: 'position:fixed;left:0;top:0;width:100vw;height:100vh;background:red',
        color: 'red; background-image:url(javascript:alert(1))',
        fontFamily: 'expression(alert(1))',
        fontSize: '12pt',
      },
    }],
  });
  assert.equal(ok, true);
  const block = targetEditor().firstElementChild;
  assert.ok(block, 'a block was rendered');
  assert.equal(block.textContent, 'hello');

  const style = block.getAttribute('style') || '';
  assert.ok(!/position\s*:/i.test(style), 'arbitrary cssText key not applied: ' + style);
  assert.ok(!/javascript/i.test(style), 'scriptable CSS value not applied: ' + style);
  assert.ok(!/expression/i.test(style), 'CSS expression not applied: ' + style);
  assert.ok(!/url\s*\(/i.test(style), 'CSS url() not applied: ' + style);
  assert.match(style, /font-size/i, 'benign allowlisted style still applied: ' + style);
});

test('remote block sync caps the number of blocks created', () => {
  editorWith();
  const blocks = Array.from({ length: MAX_SYNC_BLOCKS + 50 }, () => ({
    type: 'paragraph', content: 'x', styles: {},
  }));
  assert.equal(handleRemoteSync({ blocks }), true);
  assert.equal(targetEditor().childNodes.length, MAX_SYNC_BLOCKS);
});

test('remote HTML sync still renders safe collaborator HTML', () => {
  editorWith();
  assert.equal(handleRemoteSync('<p>from peer</p>'), true);
  assert.equal(targetEditor().querySelector('p').textContent, 'from peer');
});
