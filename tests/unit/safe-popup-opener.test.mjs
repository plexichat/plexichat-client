/**
 * Regression coverage for the print-popup navigation sink.
 *
 * A `window.open('', '_blank')` popup keeps a live `window.opener`. Print
 * documents are assembled from shared artifact content, so a crafted document
 * can include `<a target="_opener" href="https://attacker.example">` and use
 * the preview tab to navigate the app itself. `openSafePrintWindow` severs the
 * opener handle and gates the host document through the shared url-safety
 * helper before minting the popup.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { openSafePrintWindow } = await import('../../src/js/ui/safe-popup.js');

function fakeBrowser(href = 'https://app.example/app.html') {
  const calls = [];
  const popup = { opener: 'app-window', document: { write() {}, close() {} } };
  return {
    calls,
    popup,
    location: { href },
    open(...args) {
      calls.push(args);
      return popup;
    },
  };
}

test('blank print popup opens and its opener handle is severed', () => {
  const browser = fakeBrowser();
  const popup = openSafePrintWindow(browser);
  assert.equal(popup, browser.popup, 'the writable handle must be returned');
  assert.equal(popup.opener, null, 'the popup must not reach back into the app');
  assert.deepEqual(browser.calls, [['', '_blank', '']]);
});

test('host document is validated through the shared url-safety gate', () => {
  for (const href of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    '//evil.example/app.html',
    'https://user:pass@app.example/app.html',
  ]) {
    const browser = fakeBrowser(href);
    assert.equal(openSafePrintWindow(browser), null, href);
    assert.equal(browser.calls.length, 0, `no popup for unsafe host: ${href}`);
  }
});

test('an about:blank host still gets an opener-free popup', () => {
  const browser = fakeBrowser('about:blank');
  const popup = openSafePrintWindow(browser);
  assert.equal(popup, browser.popup);
  assert.equal(popup.opener, null);
});

test('a blocked or missing window.open never throws', () => {
  const blocked = fakeBrowser();
  blocked.open = () => null;
  assert.equal(openSafePrintWindow(blocked), null);
  assert.equal(openSafePrintWindow(null), null);
  assert.equal(openSafePrintWindow({ location: { href: 'https://app.example/' } }), null);
});

test('print flows no longer open raw _blank popups', () => {
  const files = [
    'src/js/plexiscribe.js',
    'src/js/whiteboard/io.js',
  ];
  for (const file of files) {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    assert.doesNotMatch(source, /window\s*\.\s*open\s*\(\s*['"]{2}\s*,\s*['"]_blank['"]/, file);
    assert.match(source, /openSafePrintWindow\(/, file);
  }
});
