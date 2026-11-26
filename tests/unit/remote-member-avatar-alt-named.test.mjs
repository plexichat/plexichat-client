/**
 * The Join federated member list renders each remote user's avatar as an
 * <img>. That image carried alt="", hiding a meaningful profile graphic from
 * assistive tech. Name the avatar from the user's username with a "Remote
 * user" fallback. Scalar source-contract check only: inspect the assignment
 * in the member-element factory. No happy-dom DOM deep-diff, no live-node
 * formatting.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
  new URL('../../src/js/join.js', import.meta.url),
  'utf8',
);

/** The avatar alt assignment inside createRemoteMemberElement. */
function memberAvatarAltLine(source) {
  const lines = source.split('\n');
  const start = lines.findIndex((l) => l.includes('createRemoteMemberElement(user)'));
  assert.ok(start >= 0, 'expected createRemoteMemberElement in join.js');
  const line = lines
    .slice(start, start + 40)
    .find((l) => /img\.alt\s*=/.test(l));
  assert.ok(line, 'expected an img.alt assignment in createRemoteMemberElement');
  return line.trim();
}

test('remote member avatar exposes a non-empty, username-derived alt', () => {
  const line = memberAvatarAltLine(SOURCE);
  assert.equal(/img\.alt\s*=\s*''/.test(line), false, 'no empty-alt remote member avatar');
  assert.match(
    line,
    /img\.alt\s*=\s*\(user\.username\s*\|\|\s*'Remote user'\)\s*\+\s*' avatar';/,
    'the alt must name the remote user and fall back to "Remote user"',
  );
});

test('remote member avatar keeps its safe URL assignment intact', () => {
  assert.equal(
    SOURCE.includes("img.src = joinSafeMediaUrl(user.avatar_url) || '/static/img/default-avatar.png';"),
    true,
    'the minimal alt fix must not disturb the avatar src guard',
  );
});
