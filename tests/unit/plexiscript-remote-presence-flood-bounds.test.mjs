/**
 * Regression: PlexiScript remote presence was unbounded.
 *
 * Gateway `presence` ops carry an arbitrary actor id. Both
 * `plexiscript.js` (`state.remotePeers`) and the editor adapter
 * (`_remoteCursors`) keyed server-supplied state by that id with no cap, so a
 * hostile or corrupt presence stream with many unique ids grew both maps (and
 * the CodeMirror decoration set built from the cursor map) without limit.
 *
 * The fix caps both maps and evicts the staleness-ordered/insertion-ordered
 * oldest entry before inserting a new actor. These tests drive the editor map
 * with a flood of distinct ids and pin the peer-map guard in the call site.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, '..', '..');

const editor = await import('../../src/js/plexiscript/editor.js');

function resetCursors() {
  for (const id of editor.getRemoteCursorIds()) editor.clearRemoteCursor(id);
  editor.remoteCursorStats.evictions = 0;
}

test('remote cursor map is capped and evicts the oldest actor on a flood', () => {
  const cap = editor.REMOTE_CURSOR_CAP;
  assert.ok(Number.isInteger(cap) && cap > 0 && cap <= 256,
    `expected a small positive cap, got ${cap}`);

  resetCursors();
  const flood = cap + 40;
  for (let i = 0; i < flood; i += 1) {
    editor.setRemoteCursor(`flood-${i}`, `Peer ${i}`, i);
  }

  const ids = editor.getRemoteCursorIds();
  assert.equal(ids.length, cap, 'remote cursor map must never exceed the cap');
  assert.equal(editor.remoteCursorStats.evictions, flood - cap,
    'every insertion past the cap evicts exactly one entry');

  for (let i = 0; i < flood - cap; i += 1) {
    assert.ok(!ids.includes(`flood-${i}`), `oldest actor flood-${i} was evicted`);
  }
  assert.ok(ids.includes(`flood-${flood - 1}`), 'most recent actor is retained');

  resetCursors();
});

test('re-setting an existing actor does not evict or grow the map', () => {
  const cap = editor.REMOTE_CURSOR_CAP;
  resetCursors();
  for (let i = 0; i < cap; i += 1) editor.setRemoteCursor(`peer-${i}`, 'Peer', i);

  const beforeCount = editor.getRemoteCursorIds().length;
  const beforeEvictions = editor.remoteCursorStats.evictions;
  for (let i = 0; i < 25; i += 1) {
    editor.setRemoteCursor(`peer-${cap - 1}`, 'Renamed peer', i);
  }

  assert.equal(editor.getRemoteCursorIds().length, beforeCount);
  assert.equal(editor.remoteCursorStats.evictions, beforeEvictions);
  assert.equal(beforeCount, cap);

  resetCursors();
});

test('the ingress site bounds remotePeers and clears the evicted cursor', () => {
  const source = readFileSync(
    join(CLIENT, 'src/js/plexiscript.js'), 'utf8',
  );
  assert.match(source, /REMOTE_CURSOR_CAP/,
    'ingress must share the editor cursor cap');
  assert.match(source, /state\.remotePeers\.size\s*>=\s*REMOTE_CURSOR_CAP/,
    'the remotePeers map must be bounded before inserting a new actor');
  assert.match(source, /state\.remotePeers\.delete\(stalestId\)/,
    'the stalest peer must be removed');
  assert.match(source, /clearRemoteCursorModule\(stalestId\)/,
    'the evicted peer must not leave a cursor decoration behind');
  assert.match(source, /String\(op\.name \|\| "User"\)\.slice\(0, 40\)/,
    'peer display names must stay length-bounded');
});
