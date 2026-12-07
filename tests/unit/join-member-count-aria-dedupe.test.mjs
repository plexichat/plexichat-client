// A11Y regression (WCAG 4.1.3): the retained "Joined Members — N" badge is a
// polite live status. Roster refreshes frequently carry an unchanged count, so
// repainting the identical string re-announces it. Instrument the text write
// and assert that only a real copy change reaches the live node. Plain stubs
// only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { syncJoinedMembersCount } from '../../src/js/join-member-count-aria.js';

function instrumentedBadge() {
  const attrs = Object.create(null);
  let text = '';
  let writes = 0;
  return {
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    get textContent() { return text; },
    set textContent(value) { text = String(value); writes += 1; },
    get writes() { return writes; },
  };
}

test('retained joined-members status writes only on a changed count copy', () => {
  const badge = instrumentedBadge();
  const section = {
    querySelector(sel) { return sel === '.Joined-members-count' ? badge : null; },
  };

  assert.equal(syncJoinedMembersCount(section, 2), true);
  assert.equal(badge.writes, 1);
  assert.equal(badge.textContent, '2');
  assert.equal(badge.getAttribute('aria-label'), '2 joined members');

  // Same roster count on later refreshes: identical copy must not re-announce.
  syncJoinedMembersCount(section, 2);
  syncJoinedMembersCount(section, '2');
  assert.equal(badge.writes, 1, 'unchanged count must not repaint the live node');
  assert.equal(badge.textContent, '2');
  assert.equal(badge.getAttribute('aria-label'), '2 joined members');

  // A genuine count change still paints exactly once and keeps semantics.
  syncJoinedMembersCount(section, 3);
  assert.equal(badge.writes, 2);
  assert.equal(badge.textContent, '3');
  assert.equal(badge.getAttribute('aria-label'), '3 joined members');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
});
