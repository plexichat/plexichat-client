/**
 * Critical-path guard for the friends QR decoder graph.
 *
 * entry-main.js imports ./friends, which used to re-export and import ./qr.js
 * statically. That put jsQR (~250 KB) plus the scanner on every chat load,
 * although the scanner and "My QR Code" panel are reached only through the
 * rarely-opened Add friend modal. The adapter keeps the synchronous QRScanner
 * / generateFriendQRCode names; the view chunk is fetched on first QR action
 * and cached. Scalar/source assertions only -- no DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const entry = read('src/js/entry-main.js');
const friends = read('src/js/friends/index.js');
const adapter = read('src/js/friends/lazy-qr.js');

test('the friends QR decoder is not on the chat initial import graph', () => {
  assert.match(entry, /import\s+['"]\.\/friends['"]/);
  assert.doesNotMatch(friends, /from\s+['"]\.\/qr\.js['"]/);
  assert.match(friends, /export\s+\*\s+from\s+['"]\.\/lazy-qr\.js['"]/);
  assert.match(friends, /import\s*\{[^}]*\bQRScanner\b[^}]*\}\s*from\s*['"]\.\/lazy-qr\.js['"]/);
});

test('the QR view is fetched through one cached dynamic import with retry', () => {
  assert.match(adapter, /import\(['"]\.\/qr\.js['"]\)/);
  assert.match(adapter, /if \(!pending\)/);
  assert.match(adapter, /pending = null; \/\/ retry after a transient chunk-load failure/);
});

test('the QR call sites keep their synchronous names and safe no-op stop', () => {
  assert.match(adapter, /const QRScanner = \{/);
  assert.match(adapter, /return ready \? ready\.QRScanner\.stop\(\) : undefined/);
  assert.match(adapter, /function generateFriendQRCode\(/);
});

test('earlier lazy-loading guards stay untouched', () => {
  assert.match(entry, /import\s+['"]\.\/lazy-suite['"]/);
  assert.match(entry, /import\s+['"]\.\/lazy-editors['"]/);
  assert.match(entry, /import\s+['"]\.\/servers['"]/);
  for (const mod of ['suite/launcher', 'artifact-editor', 'plexiscribe', 'plexiscript', 'whiteboard']) {
    assert.doesNotMatch(entry, new RegExp(`import\\s+['"]\\./${mod}['"]`));
  }
});
