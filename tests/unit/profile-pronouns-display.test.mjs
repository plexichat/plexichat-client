// Pronouns display in the profile modal: the value comes from the
// visibility-projected profile GET, is painted as text next to the display
// name, and is hidden (occupying no layout) when unset or withheld. Scalar/
// attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_PROFILE_PRONOUNS_LENGTH,
  profilePronounsText,
  syncProfilePronouns,
} from '../../src/js/profile-pronouns.js';

function stubPronounsEl() {
  const toggled = [];
  return {
    textContent: 'stale/them',
    toggled,
    classList: {
      toggle(name, force) {
        toggled.push([name, force]);
      },
    },
  };
}

test('pronouns text unwraps envelope and flat profiles', () => {
  assert.equal(profilePronounsText({ pronouns: 'they/them' }), 'they/them');
  assert.equal(
    profilePronounsText({ profile: { pronouns: '  she/her  ' } }),
    'she/her',
  );
});

test('pronouns text is empty for unset, withheld or malformed payloads', () => {
  assert.equal(profilePronounsText(null), '');
  assert.equal(profilePronounsText(undefined), '');
  assert.equal(profilePronounsText({}), '');
  assert.equal(profilePronounsText({ profile: { user_id: '1' } }), '');
  assert.equal(profilePronounsText({ pronouns: null }), '');
  assert.equal(profilePronounsText({ pronouns: '' }), '');
  assert.equal(profilePronounsText({ pronouns: '   ' }), '');
  assert.equal(profilePronounsText({ pronouns: 42 }), '');
  assert.equal(profilePronounsText({ error: { message: 'boom' } }), '');
  assert.equal(profilePronounsText('they/them'), '');
});

test('pronouns text is capped at the backend length limit', () => {
  const long = 'x'.repeat(MAX_PROFILE_PRONOUNS_LENGTH + 10);
  assert.equal(profilePronounsText({ pronouns: long }).length, 40);
});

test('sync paints pronouns as text and unhides the element', () => {
  const el = stubPronounsEl();
  assert.equal(syncProfilePronouns(el, { profile: { pronouns: 'they/them' } }), true);
  assert.equal(el.textContent, 'they/them');
  assert.deepEqual(el.toggled, [['hidden', false]]);
  assert.equal(syncProfilePronouns(null, { pronouns: 'they/them' }), false);
});

test('sync clears a stale value and hides the element when unset', () => {
  const el = stubPronounsEl();
  assert.equal(syncProfilePronouns(el, null), true);
  assert.equal(el.textContent, '');
  assert.deepEqual(el.toggled, [['hidden', true]]);
});

test('both profile modal paths paint through the helper', () => {
  const membersSrc = readFileSync(new URL('../../src/js/members.js', import.meta.url), 'utf8');
  assert.match(membersSrc, /syncProfilePronouns/);
  assert.match(membersSrc, /getUserProfile\(userId\)/);
  const friendsSrc = readFileSync(
    new URL('../../src/js/friends/profile/index.js', import.meta.url),
    'utf8',
  );
  assert.match(friendsSrc, /syncProfilePronouns/);
  assert.match(friendsSrc, /getUserProfile/);
});

test('the modal markup carries a hidden-by-default pronouns slot', () => {
  const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
  assert.match(html, /id="profile-pronouns"[^>]*class="profile-pronouns hidden"/);
});
