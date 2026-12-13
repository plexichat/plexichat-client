/**
 * A11y regression for target="_blank" anchors that previously relied on bare
 * visible text. Every changed anchor must expose an explicit, single
 * "... in a new tab" accessible indication. All checks are scalar string /
 * attribute scans of source files -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(join(ROOT, rel), 'utf8');

// Exact attribute/markup strings introduced by the fix (one per changed link).
const INDICATIONS = [
  ['src/js/modules/messages/message-parser.js',
    'aria-label="${safeUrl} (opens in a new tab)"', 'invite URL link'],
  ['src/js/modules/messages/message-parser.js',
    'aria-label="${safeResolvedUrl} (opens in a new tab)"', 'general URL link'],
  ['src/js/modules/messages/message-parser.js',
    'aria-label="Open video preview in a new tab"', 'video poster link'],
  ['src/js/modules/messages/message-parser.js',
    'aria-label="${title} (opens in a new tab)"', 'embed title link'],
  ['src/js/modules/messages/message-ui-dialogs.js',
    'aria-label="Download File Instead (opens in a new tab)"', 'PDF fallback link'],
  ['src/js/plexiscribe/editor.js',
    '<span class="pcx-sr-only"> (opens in a new tab)</span>', 'formatted link'],
  ['src/js/ui/markdown.js',
    'aria-label="${escapeHtml(link.label)} (opens in a new tab)"', 'markdown link'],
  ['src/js/voice/media.js',
    'aria-label="Open Server (opens in a new tab)"', 'voice cert link'],
  ['src/js/websocket.js',
    'aria-label="Learn more about why you were logged out (opens in a new tab)"', 'logout help link'],
  ['src/settings.html',
    'aria-label="Documentation (opens in a new tab)"', 'settings docs link'],
  ['src/settings.html',
    'aria-label="Read more (opens in a new tab)"', 'settings help link'],
];

test('each changed blank-target anchor exposes a new-tab indication', () => {
  for (const [file, needle, label] of INDICATIONS) {
    assert.ok(read(file).includes(needle), `${file}: ${label} is missing ${needle}`);
  }
});

test('no changed anchor announces the new-tab hint more than once', () => {
  for (const [file, needle, label] of INDICATIONS) {
    const hits = read(file).split(needle).length - 1;
    assert.equal(hits, 1, `${file}: ${label} expected one hint, found ${hits}`);
  }
});

test('opener protection is untouched on all assessed blank-target anchors', () => {
  const counts = [
    ['src/js/modules/messages/message-parser.js', 5],
    ['src/js/modules/messages/message-ui-dialogs.js', 1],
    ['src/js/plexiscribe/editor.js', 1],
    ['src/js/ui/markdown.js', 1],
    ['src/js/voice/media.js', 1],
    ['src/js/websocket.js', 2],
    ['src/settings.html', 2],
  ];
  for (const [file, expected] of counts) {
    const found = (read(file).match(/target="_blank" rel="noopener noreferrer"/g) || []).length;
    assert.equal(found, expected, `${file}: expected ${expected} protected anchors, found ${found}`);
  }
});

test('certificate-warning Open Server link keeps its explicit new-tab instruction context', () => {
  const src = read('src/js/websocket.js');
  const hint = src.indexOf('open the server in a new tab');
  assert.ok(hint >= 0, 'the modal still instructs that the button opens a new tab');
  const link = src.indexOf('class="btn btn-primary">Open Server</a>', hint);
  assert.ok(link >= 0 && link - hint < 600,
    'the explicit instruction still immediately precedes the Open Server link');
});
