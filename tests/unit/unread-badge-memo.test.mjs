// Perf + correctness regression for the channel-list unread badge path.
//
// Both channel renderers (modules/servers/channels.js and
// modules/servers/parts/server-list.js) used to call normalizeUnreadCount()
// and rebuild the badge string for *every* channel on *every* render. The
// badge is a pure function of the server-supplied count, so it now goes
// through a bounded memo keyed by that count value (the state version).
// Repeated renders reuse the derived markup; a changed count is a new version
// and can never serve a stale badge. Perf is asserted with deterministic
// derivation counters, not wall-clock timing.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BADGE_MEMO_CAP,
  getUnreadBadgeHtml,
  getUnreadBadgeMemoStats,
  resetUnreadBadgeMemoStats,
  invalidateUnreadBadgeMemo,
} from '../../src/js/unread-badge-memo.js';
import { normalizeUnreadCount } from '../../src/js/unread-badge.js';

function reset() {
  invalidateUnreadBadgeMemo();
  resetUnreadBadgeMemoStats();
}

// Reference: the expected badge for a count. The visible label stays capped at
// "99+", with the exact count exposed in title/aria-label (see the helper).
function referenceHtml(rawCount) {
  const count = normalizeUnreadCount(rawCount);
  if (count <= 0) return '';
  const label = `${count} unread message${count === 1 ? '' : 's'}`;
  return `<span class="unread-count-badge" title="${label}" aria-label="${label}">${count > 99 ? '99+' : count}</span>`;
}

test('badge markup is byte-identical to the original inline expression', () => {
  reset();
  for (const raw of [0, -1, 1, 2, 42, 99, 100, 101, 9999, '7', 'abc', null, undefined, NaN, Infinity, 3.9]) {
    assert.equal(getUnreadBadgeHtml(raw), referenceHtml(raw), `markup for ${String(raw)}`);
  }
});

test('repeated renders of unchanged counts are cache hits (measured reduction)', () => {
  reset();
  // Simulate 200 channels x 50 full re-renders with the same count map.
  const counts = Array.from({ length: 200 }, (_, i) => (i % 5) + 1);
  for (let render = 0; render < 50; render += 1) {
    for (const count of counts) getUnreadBadgeHtml(count);
  }
  const stats = getUnreadBadgeMemoStats();
  assert.equal(stats.computations, 5,
    'only the 5 distinct count versions are ever derived, not 10,000 renders');
  assert.ok(stats.computations < counts.length, 'work is reduced below one full render');
  assert.equal(stats.size, 5, 'the memo holds one entry per distinct version');
});

test('a changed count is a new state version (no stale badge)', () => {
  reset();
  assert.equal(getUnreadBadgeHtml(3), referenceHtml(3));
  assert.equal(getUnreadBadgeHtml(3), referenceHtml(3));
  assert.equal(getUnreadBadgeMemoStats().computations, 1);

  // Same channel, bumped count: different version => recomputed, correct value.
  const bumped = getUnreadBadgeHtml(4);
  assert.equal(bumped, referenceHtml(4));
  assert.equal(getUnreadBadgeMemoStats().computations, 2);

  // Reverting to the earlier version must still return the correct old badge.
  assert.equal(getUnreadBadgeHtml(3), referenceHtml(3));
});

test('memo is bounded: churning distinct versions evicts old entries', () => {
  reset();
  for (let i = 0; i < BADGE_MEMO_CAP * 3; i += 1) getUnreadBadgeHtml(i);
  const saturated = getUnreadBadgeMemoStats();
  assert.equal(saturated.size, BADGE_MEMO_CAP, 'cache never exceeds its cap');

  // Replay the very first version: it was evicted, so it is recomputed.
  const beforeReplay = saturated.computations;
  assert.equal(getUnreadBadgeHtml(0), referenceHtml(0));
  assert.equal(getUnreadBadgeMemoStats().computations, beforeReplay + 1,
    'an evicted version is recomputed rather than retained forever');
});

test('invalidateUnreadBadgeMemo drops all entries immediately', () => {
  reset();
  getUnreadBadgeHtml(9);
  assert.equal(getUnreadBadgeMemoStats().size, 1);
  invalidateUnreadBadgeMemo();
  assert.equal(getUnreadBadgeMemoStats().size, 0, 'bulk invalidation clears the memo');
  const before = getUnreadBadgeMemoStats().computations;
  getUnreadBadgeHtml(9);
  assert.equal(getUnreadBadgeMemoStats().computations, before + 1,
    'a post-invalidation read is recomputed');
});

test('untrusted payloads never become live markup', () => {
  reset();
  const evil = '<img src=x onerror="window.__pwned=1">';
  for (const payload of [evil, '"><script>x</script>', { toString: () => evil }, '__proto__']) {
    const html = getUnreadBadgeHtml(payload);
    assert.equal(html, referenceHtml(payload));
    assert.equal(html.includes('<img'), false, 'no raw markup from the payload is emitted');
    assert.equal(html.includes('<script'), false);
  }
  // A "__proto__"-like numeric coercion must not poison the Map prototype.
  assert.equal(getUnreadBadgeHtml('0'), '');
  assert.equal(Object.getPrototypeOf({}) , Object.prototype);
});
