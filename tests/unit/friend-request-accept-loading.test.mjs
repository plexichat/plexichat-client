// Regression: the incoming friend-request row's Accept button had no in-flight
// state. A double-click (or a slow accept) fired PlexiAPI.acceptFriendRequest
// more than once, and the row gave no feedback while the request was pending.
// The handler now guards re-entry and disables / aria-busies the button until
// the action settles, restoring it in `finally` so a failed accept can be
// retried. On success the list refresh replaces the row anyway.
//
// These are scalar/boolean source assertions in the style of
// friend-request-signal.test.mjs -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(
  new URL('../../src/js/friends/lists/requests.js', import.meta.url),
  'utf8',
);

function acceptHandler() {
  const start = src.indexOf("item.querySelector('.btn-accept')");
  assert.notEqual(start, -1, 'accept button is located in createFriendRequestItem');
  const end = src.indexOf("item.querySelector('.btn-decline')", start);
  assert.notEqual(end, -1, 'decline button follows accept button');
  return src.slice(start, end);
}

test('Accept blocks duplicate clicks while a request is in flight', () => {
  const h = acceptHandler();
  assert.equal(/if\s*\(\s*accepting\s*\)\s*return/.test(h), true, 're-entry is guarded by an in-flight flag');
});

test('Accept exposes a loading state while pending and restores it after', () => {
  const h = acceptHandler();
  assert.equal(/\.disabled\s*=\s*true/.test(h), true, 'button disabled before the request');
  assert.equal(/\.disabled\s*=\s*false/.test(h), true, 'button re-enabled after the request settles');
  assert.equal(/aria-busy/.test(h), true, 'aria-busy communicates pending state to assistive tech');
});

test('Accept awaits the action and restores state in finally', () => {
  const h = acceptHandler();
  assert.equal(/await\s+acceptFriendRequest\s*\(/.test(h), true, 'handler awaits the accept action');
  assert.equal(/try\s*\{/.test(h), true, 'try block present');
  assert.equal(/finally\s*\{/.test(h), true, 'state restored in finally on success and failure');
});
