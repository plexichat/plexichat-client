// Regression: the icon-only friend-request action buttons in the sidebar rows
// ("Accept", "Decline", "Cancel Request") exposed only generic accessible
// names. With several request rows on screen, a screen-reader user could not
// tell which user an action applied to. The render path now builds an accurate
// aria-label that names both the action and the request's user.
// Scalar/attribute-only source assertions: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/friends/lists/requests.js', import.meta.url),
  'utf8',
);

const CASES = [
  {
    name: 'Accept',
    needle: 'title="Accept" aria-label="Accept friend request from ${safeHtmlText(displayName)}"',
  },
  {
    name: 'Decline',
    needle: 'title="Decline" aria-label="Decline friend request from ${safeHtmlText(displayName)}"',
  },
  {
    name: 'Cancel Request',
    needle: 'title="Cancel Request" aria-label="Cancel friend request to ${safeHtmlText(displayName)}"',
  },
];

for (const c of CASES) {
  test(`${c.name} icon-only control names the action and the user`, () => {
    assert.equal(SRC.includes(c.needle), true, `missing: ${c.needle}`);
  });
}

test('displayName is HTML-escaped before entering the aria-label attribute', () => {
  assert.equal(
    /\$\{safeHtmlText\(displayName\)\}/.test(SRC),
    true,
    'aria-label interpolates the escaped display name, not the raw username',
  );
});

test('generic action-only accessible names are gone from the request rows', () => {
  assert.equal(SRC.includes('aria-label="Accept"'), false, 'no bare Accept name');
  assert.equal(SRC.includes('aria-label="Decline"'), false, 'no bare Decline name');
  assert.equal(SRC.includes('aria-label="Cancel request"'), false, 'no bare Cancel name');
});
