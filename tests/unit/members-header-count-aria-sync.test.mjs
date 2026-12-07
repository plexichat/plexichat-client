// Accessibility regression (WCAG 4.1.2 Name, Role, Value / 4.1.3 Status
// Messages): the retained members-sidebar header count ("Members — N") was
// repainted with a bare textContent assignment on every roster render, with no
// accessible name mirroring it and no live region. The sync helper now paints
// the text, its name and the live semantics from one normalized count on every
// update path. Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeMemberCount,
  membersHeaderLabel,
  syncMembersHeaderCount,
} from '../../src/js/members-header-count-aria.js';

const MEMBERS_SRC = new URL('../../src/js/members.js', import.meta.url);

function stubHeader() {
  const attrs = Object.create(null);
  return {
    textContent: '',
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('member count normalizes untrusted values', () => {
  assert.equal(normalizeMemberCount(12), 12);
  assert.equal(normalizeMemberCount('7'), 7);
  assert.equal(normalizeMemberCount(-3), 0);
  assert.equal(normalizeMemberCount('nope'), 0);
  assert.equal(normalizeMemberCount(2.9), 2);
  assert.equal(normalizeMemberCount(Infinity), 0);
});

test('accessible name mirrors the painted members count', () => {
  assert.equal(membersHeaderLabel(0), 'Members — 0');
  assert.equal(membersHeaderLabel(1), 'Members — 1');
  assert.equal(membersHeaderLabel(800), 'Members — 800');
  assert.equal(membersHeaderLabel('12abc'), 'Members — 0');
});

test('sync paints text, name and live semantics together', () => {
  const header = stubHeader();
  assert.equal(syncMembersHeaderCount(header, 4), true);
  assert.equal(header.textContent, 'Members — 4');
  assert.equal(header.getAttribute('aria-label'), 'Members — 4');
  assert.equal(header.getAttribute('aria-live'), 'polite');
  assert.equal(header.getAttribute('aria-atomic'), 'true');
  // Heading role is preserved: no role override that would break navigation.
  assert.equal(header.getAttribute('role'), null);
  assert.equal(syncMembersHeaderCount(null, 4), false);
});

test('every members render routes through the sync helper', () => {
  const src = readFileSync(MEMBERS_SRC, 'utf8');
  assert.match(src, /import \{ syncMembersHeaderCount \} from ['"]\.\/members-header-count-aria\.js['"]/);
  assert.match(src, /syncMembersHeaderCount\(headerEl, total\)/);
  assert.doesNotMatch(src, /headerEl\.textContent\s*=/, 'no path paints text without syncing the name');
});
