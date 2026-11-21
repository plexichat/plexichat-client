/**
 * Regression: PlexiScribe's contenteditable composer had no `paste` handler, so
 * rich HTML carried on the clipboard was inserted verbatim into the live editor
 * DOM by the browser's native contenteditable paste. A crafted clipboard
 * payload containing <script>, event handlers or javascript:/data: URLs became
 * active markup in the app origin. Only the *export* and *remote/collab* render
 * paths were sanitized; the local paste path had no guard at all.
 *
 * The fix intercepts `paste`, sanitizes clipboard `text/html` through the
 * shared fail-closed scrubber and inserts only the sanitized fragment. Plain
 * text pastes (no text/html flavour) are left to the browser unchanged.
 *
 * Assertions are boolean (no deep happy-dom object diffs).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
// Exercise the browser (DOMParser) sanitizer path, not just the regex fallback.
globalThis.DOMParser = window.DOMParser;
window.getSelection = () => ({
  rangeCount: 0,
  removeAllRanges() {},
  addRange() {},
  getRangeAt() { throw new Error('no active selection in this test'); },
});
window.showToast = () => {};

const { createEditor } = await import('../../src/js/plexiscribe/editor.js');

const PAYLOAD =
  '<div onmouseover="window.__pwned=1">' +
  '<script>window.__pwned=1</script>' +
  '<a href="javascript:alert(1)">unsafe</a>' +
  '<img src=x onerror="window.__pwned=1">' +
  '<iframe src="javascript:alert(1)"></iframe>' +
  '<a href="https://safe.example/ok" onclick="evil()">safe</a>' +
  '<b>bold</b>' +
  '</div>';

function pasteHtml(element, html) {
  const ev = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', {
    value: { getData: (type) => (type === 'text/html' ? html : '') },
  });
  element.dispatchEvent(ev);
  return ev;
}

test('non-vacuous: the fixture really contains active markup', () => {
  assert.equal(PAYLOAD.includes('<script>'), true);
  assert.equal(PAYLOAD.includes('onerror='), true);
  assert.equal(PAYLOAD.includes('onmouseover='), true);
  assert.equal(PAYLOAD.includes('onclick='), true);
  assert.equal(PAYLOAD.includes('javascript:'), true);
});

test('rich-HTML paste is intercepted and sanitized before insertion', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const editor = createEditor(container, {
    blocks: [{ id: 'b1', type: 'paragraph', content: 'start', styles: {} }],
  });
  const before = container.innerHTML;

  const ev = pasteHtml(editor.element, PAYLOAD);

  // The raw native paste must be cancelled - otherwise the browser inserts the
  // unfiltered clipboard HTML and the payload becomes live markup.
  assert.equal(ev.defaultPrevented, true, 'rich-HTML paste must be intercepted');

  const html = container.innerHTML.toLowerCase();
  assert.equal(html.includes('<script'), false, 'script tag stripped');
  assert.equal(html.includes('onerror'), false, 'img onerror stripped');
  assert.equal(html.includes('onmouseover'), false, 'div handler stripped');
  assert.equal(html.includes('onclick'), false, 'anchor handler stripped');
  assert.equal(html.includes('javascript:'), false, 'scriptable URLs stripped');
  assert.equal(html.includes('<iframe'), false, 'active element stripped');
  assert.equal(html.includes('window.__pwned'), false, 'no executable payload survives');

  // Non-vacuous: benign rich formatting and safe URLs survive, and content was
  // actually inserted (so the test cannot pass by simply dropping the paste).
  assert.equal(html.includes('<b>bold</b>'), true, 'rich formatting preserved');
  assert.equal(html.includes('safe.example/ok'), true, 'safe href preserved');
  assert.equal(html.includes('<img'), true, 'benign image preserved');
  assert.equal(container.innerHTML !== before, true, 'paste actually inserted content');
});

test('plain-text paste (no text/html flavour) is left to the browser', () => {
  const container = document.createElement('div');
  const editor = createEditor(container, { blocks: [] });
  const ev = pasteHtml(editor.element, '');
  assert.equal(ev.defaultPrevented, false, 'plain-text paste must not be hijacked');
});
