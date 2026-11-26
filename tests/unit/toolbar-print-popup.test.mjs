/**
 * Regression coverage for the PlexiScript toolbar print popup.
 *
 * The toolbar's print handler used to call `window.open('', '_blank')`, which
 * leaves the new document with a live `window.opener`. Because the print
 * document is assembled from editor content, a crafted document could carry
 * `<a target="_opener" href="https://attacker.example">` and navigate the app
 * tab itself (reverse tabnabbing). The handler must instead route through the
 * shared `openSafePrintWindow()` helper, which validates the host document and
 * severs the opener before returning a writable print handle.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TOOLBAR = join(process.cwd(), 'src/js/plexiscript/toolbar.js');

test('toolbar print popup never opens a raw window.opener-retaining _blank window', () => {
  const source = readFileSync(TOOLBAR, 'utf8');
  // No raw window.open of any kind belongs in this module: the print flow must
  // go through the shared helper so the opener is severed and the host checked.
  assert.doesNotMatch(source, /window\s*\.\s*open\s*\(/);
});

test('toolbar imports and calls the shared openSafePrintWindow helper', () => {
  const source = readFileSync(TOOLBAR, 'utf8');
  assert.match(
    source,
    /import\s*\{[^}]*\bopenSafePrintWindow\b[^}]*\}\s*from\s*["'][^"']*ui\/safe-popup\.js["']/,
    'openSafePrintWindow must be imported from the shared ui/safe-popup.js module'
  );
  assert.match(source, /\bopenSafePrintWindow\(\)/, 'the print handler must call openSafePrintWindow()');
});

test('toolbar print flow remains behavior-preserving after the helper swap', () => {
  const source = readFileSync(TOOLBAR, 'utf8');
  // A behavior-preserving swap keeps the writable-handle print flow intact;
  // the guard must stay so a blocked popup does not throw.
  assert.match(source, /var\s+win\s*=\s*openSafePrintWindow\(\)/);
  assert.match(source, /if\s*\(\s*!\s*win\s*\)\s*return/);
  assert.match(source, /win\.document\.write\(/);
  assert.match(source, /win\.document\.close\(\)/);
  assert.match(source, /win\.print\(\)/);
});
