/**
 * PlexiStash share panel renders each grantee's profile avatar as an <img>.
 * That image carried alt="", hiding a meaningful profile graphic from
 * assistive tech. Name the avatar from the grantee's username with a
 * subject-id fallback. Scalar source-contract check only: inspect the
 * assignment in the share-grants renderer. No happy-dom DOM deep-diff, no
 * live-node formatting.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
  new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
  'utf8',
);

/** The avatar alt assignment inside the share-grants renderer. */
function shareAvatarAltLine(source) {
  const lines = source.split('\n');
  const start = lines.findIndex((l) => l.includes("const avatar = document.createElement('img');"));
  assert.ok(start >= 0, 'expected a share avatar <img> in workspace.js');
  const line = lines
    .slice(start, start + 10)
    .find((l) => /avatar\.alt\s*=/.test(l));
  assert.ok(line, 'expected an avatar.alt assignment in the share renderer');
  return line.trim();
}

test('PlexiStash share avatar exposes a non-empty, grantee-derived alt', () => {
  const line = shareAvatarAltLine(SOURCE);
  assert.equal(/avatar\.alt\s*=\s*''/.test(line), false, 'no empty-alt share avatar');
  assert.match(
    line,
    /avatar\.alt\s*=\s*\(grant\.username\s*\|\|\s*`User \$\{grant\.subject_id\}`\)\s*\+\s*' avatar';/,
    'the alt must name the grantee and fall back to the subject id',
  );
});

test('PlexiStash share avatar keeps its safe URL assignment intact', () => {
  assert.equal(
    SOURCE.includes('avatar.src = avatarUrl;'),
    true,
    'the minimal alt fix must not disturb the avatar src guard',
  );
});
