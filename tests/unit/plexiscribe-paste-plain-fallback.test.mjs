/**
 * Regression: PlexiScribe intercepts a clipboard `text/html` flavour, sanitizes
 * it and inserts the result. When the HTML flavour is made entirely of active
 * markup (e.g. a <script>/<iframe> copied from a devtools view), sanitizing it
 * leaves an empty string. The old handler returned early — silently dropping the
 * whole paste, including the real `text/plain` content the user actually copied.
 *
 * The fix falls back to the plain-text flavour (inserted as inert text nodes so
 * no clipboard markup can become live) and shows a feedback toast, so a paste
 * is never silently lost.
 *
 * Assertions are scalar/boolean only (no deep happy-dom object diffs).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
// No active selection: the fallback appends to the editor root.
window.getSelection = () => ({
  rangeCount: 0,
  removeAllRanges() {},
  addRange() {},
  getRangeAt() { throw new Error('no active selection in this test'); },
});

let toasts = [];
window.showToast = (message, type) => { toasts.push({ message, type }); };

const { createEditor } = await import('../../src/js/plexiscribe/editor.js');

const HTML_ONLY_UNSAFE = '<script>alert(1)</script><iframe src="https://evil.example"></iframe>';
const PLAIN_MULTILINE = 'Meeting notes line one\nline two\nline three';

function pasteHtmlOnly(element, data) {
  const ev = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', {
    value: { getData: (type) => (type in data ? data[type] : '') },
  });
  element.dispatchEvent(ev);
  return ev;
}

test('non-vacuous: the html fixture carries no visible text, the plain fixture does', () => {
  assert.equal(HTML_ONLY_UNSAFE.includes('<script'), true);
  assert.equal(HTML_ONLY_UNSAFE.includes('<iframe'), true);
  const withoutActiveElements = HTML_ONLY_UNSAFE
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .trim();
  assert.equal(withoutActiveElements, '', 'fixture is nothing but active elements');
  assert.equal(PLAIN_MULTILINE.includes('line one'), true);
  assert.equal(PLAIN_MULTILINE.includes('\n'), true);
});

test('an html-only-unsafe paste keeps the clipboard plain text instead of dropping it', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const editor = createEditor(container, {
    blocks: [{ id: 'b1', type: 'paragraph', content: 'start', styles: {} }],
  });
  toasts = [];

  const ev = pasteHtmlOnly(editor.element, {
    'text/plain': PLAIN_MULTILINE,
    'text/html': HTML_ONLY_UNSAFE,
  });

  // The rich flavour is still intercepted (never let raw markup reach the DOM).
  assert.equal(ev.defaultPrevented, true);
  // Core of the defect: the copied text must survive the paste.
  const text = editor.element.textContent || '';
  assert.equal(text.includes('Meeting notes line one'), true, 'first line preserved');
  assert.equal(text.includes('line two'), true, 'second line preserved');
  assert.equal(text.includes('line three'), true, 'third line preserved');
  // No active markup from the clipboard became live content.
  assert.equal(text.includes('alert(1)'), false, 'script body not inserted');
});

test('an empty sanitized paste is still intercepted so raw markup never falls through', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const editor = createEditor(container, { blocks: [] });
  toasts = [];

  const ev = pasteHtmlOnly(editor.element, {
    'text/plain': '',
    'text/html': HTML_ONLY_UNSAFE,
  });

  assert.equal(ev.defaultPrevented, true, 'rich paste stays intercepted');
  assert.equal((editor.element.textContent || '').includes('alert(1)'), false);
  assert.equal(toasts.length, 0, 'no feedback toast when there is no content to insert');
});

test('the plain-text fallback tells the user formatting was not preserved', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const editor = createEditor(container, { blocks: [] });
  toasts = [];

  pasteHtmlOnly(editor.element, {
    'text/plain': PLAIN_MULTILINE,
    'text/html': HTML_ONLY_UNSAFE,
  });

  assert.equal(toasts.length > 0, true, 'a feedback toast was shown');
  assert.equal(
    toasts.some((t) => typeof t.message === 'string' && /plain text/i.test(t.message)),
    true,
    'feedback explains only plain text was inserted',
  );
});
