/**
 * WCAG 1.1.1 regression: the avatar presence dot in the server member list was
 * an otherwise empty <span> whose state was carried only by colour, so assistive
 * tech announced nothing. The render path now exposes role=img plus an
 * accessible name derived solely from the allowlisted presence class.
 *
 * Scalar source-contract assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function source(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

const SAFETY = source('../../src/js/ui/member-render-safety.js');
const MEMBERS = source('../../src/js/members.js');

test('presence dot label helper maps every allowlisted state to the announced name', () => {
  assert.match(SAFETY, /export function presenceDotLabel\(status\) \{/);
  assert.match(SAFETY, /case 'online': return 'Online';/);
  assert.match(SAFETY, /case 'idle': return 'Idle';/);
  assert.match(SAFETY, /case 'dnd': return 'Do Not Disturb';/);
  assert.match(SAFETY, /default: return 'Offline';/);
});

test('member list avatar dot exposes role=img and a derived accessible name', () => {
  const dotLines = MEMBERS.split('\n').filter((l) => l.includes('class="presence-dot'));
  assert.equal(dotLines.length, 1, 'the member list has one avatar dot render site');
  for (const line of dotLines) {
    assert.match(line, /role="img"/, `dot must be an image: ${line}`);
    assert.match(line, /aria-label="\$\{escapeAttribute\(presenceDotLabel\(row\.presenceClass\)\)\}"/,
      `dot accessible name must derive from the allowlisted class: ${line}`);
  }
});

test('no member list avatar dot is rendered as an unnamed span', () => {
  const unnamed = MEMBERS.split('\n').filter(
    (l) => l.includes('class="presence-dot') && (!l.includes('aria-label') || !l.includes('role="img"')),
  );
  assert.equal(unnamed.length, 0, `unnamed dots: ${unnamed.length}`);
});

test('presence dot label only trusts the allowlisted presence token', () => {
  assert.match(MEMBERS, /presenceDotLabel\(row\.presenceClass\)/);
  assert.doesNotMatch(MEMBERS, /presenceDotLabel\(member\.presence/);
});
