import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// PlexiAPI resolves with {error} rather than throwing, so a friend action that
// merely toasts the error and resolves with no value is indistinguishable from
// success to its caller. They now mirror sendMessage/editMessage and answer
// `true` on success and `null` on refusal, so a caller can react instead of
// assuming the mutation happened. The dialogs' existing close-on-submit
// behaviour is unchanged (and pinned by tests/e2e/friends.spec.cjs).

const requests = fs.readFileSync(
  new URL('../../src/js/friends/actions/requests.js', import.meta.url),
  'utf8',
);
const friendship = fs.readFileSync(
  new URL('../../src/js/friends/actions/friendship.js', import.meta.url),
  'utf8',
);
const blocking = fs.readFileSync(
  new URL('../../src/js/friends/actions/blocking.js', import.meta.url),
  'utf8',
);

function actionBody(src, name) {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start !== -1, `${name} is defined`);
  return src.slice(start, src.indexOf('\n}', start));
}

test('sendFriendRequest reports success with true and refusal with null', () => {
  const body = actionBody(requests, 'sendFriendRequest');
  assert.match(body, /return true;/, 'success resolves true');
  assert.match(body, /return null;/, 'a refusal resolves null');
  assert.doesNotMatch(body, /@returns \{Promise<void>\}/, 'the void JSDoc is gone');
});

test('the remaining friendship actions report an explicit signal', () => {
  for (const name of ['acceptFriendRequest', 'declineFriendRequest', 'cancelFriendRequest']) {
    const body = actionBody(requests, name);
    assert.match(body, /return true;/, `${name} resolves true on success`);
    assert.match(body, /return null;/, `${name} resolves null on refusal`);
  }
  assert.match(actionBody(friendship, 'removeFriend'), /return null;/);
  assert.match(actionBody(blocking, 'blockUser'), /return null;/);
  assert.match(actionBody(blocking, 'unblockUser'), /return null;/);
});
