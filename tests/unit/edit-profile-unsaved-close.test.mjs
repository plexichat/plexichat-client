// Regression: the Edit Profile dialog (#edit-profile-modal) edits the bio and
// the custom status. Every dismissal -- X, Cancel, overlay, Escape, or a
// programmatic close -- used to reset the form with no warning, silently
// dropping typed text. The dialog now snapshots its fields after prefill and
// vetoes closeModal() until the user confirms the discard; a successful save
// clears the snapshot so it never prompts.
//
// Plain stubs + scalar/boolean assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const {
  PROFILE_DISCARD_MESSAGE,
  PROFILE_DRAFT_FIELD_IDS,
  profileDraftSnapshot,
  isProfileDraftDirty,
  mayDiscardProfileDraft,
} = await import('../../src/js/features/profile-draft.js');

const profileSrc = readFileSync(
  new URL('../../src/js/features/profile.js', import.meta.url), 'utf8',
);
const modalSrc = readFileSync(
  new URL('../../src/js/ui/modal.js', import.meta.url), 'utf8',
);

test('the draft snapshot covers the bio and the custom-status fields', () => {
  assert.equal(PROFILE_DRAFT_FIELD_IDS.includes('profile-bio'), true);
  assert.equal(PROFILE_DRAFT_FIELD_IDS.includes('profile-status'), true);
  const snap = profileDraftSnapshot({
    'profile-bio': 'new bio',
    'profile-status': 'heads down',
  });
  assert.equal(snap[PROFILE_DRAFT_FIELD_IDS.indexOf('profile-bio')], 'new bio');
  assert.equal(snap[PROFILE_DRAFT_FIELD_IDS.indexOf('profile-status')], 'heads down');
  assert.equal(profileDraftSnapshot({})[0], '', 'missing field normalizes to empty');
});

test('a typed or cleared value is dirty; an unchanged value is clean', () => {
  const clean = profileDraftSnapshot({ 'profile-bio': 'old', 'profile-status': '' });
  assert.equal(
    isProfileDraftDirty({ 'profile-bio': 'old', 'profile-status': '' }, clean),
    false,
    'unchanged draft is clean',
  );
  assert.equal(
    isProfileDraftDirty({ 'profile-bio': 'new', 'profile-status': '' }, clean),
    true,
    'typed change is dirty',
  );
  assert.equal(
    isProfileDraftDirty({ 'profile-bio': '', 'profile-status': '' }, clean),
    true,
    'clearing a prefilled value is a real edit',
  );
  assert.equal(
    isProfileDraftDirty({ 'profile-bio': 'new' }, null),
    false,
    'no snapshot means nothing to discard',
  );
});

test('a dirty close fails closed without an explicit confirmation', () => {
  assert.equal(mayDiscardProfileDraft(false, undefined), true, 'clean closes without a prompt');
  assert.equal(mayDiscardProfileDraft(true, undefined), false, 'no confirmer => never discard silently');
  assert.equal(mayDiscardProfileDraft(true, () => false), false, 'cancelling preserves the draft');
  assert.equal(mayDiscardProfileDraft(true, () => true), true, 'confirming allows the close');
  assert.equal(typeof PROFILE_DISCARD_MESSAGE, 'string');
  assert.equal(PROFILE_DISCARD_MESSAGE.length > 0, true);
});

test('closeModal consults the opt-in veto before hiding a dialog', async () => {
  // Minimal plain stubs: no happy-dom, no deep DOM assertions.
  const classes = new Set();
  const modal = {
    id: 'edit-profile-modal',
    classList: {
      add(c) { classes.add(c); },
      remove() {},
      contains(c) { return classes.has(c); },
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    hasAttribute: () => true,
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    focus() {},
    parentElement: null,
  };
  globalThis.document = {
    getElementById: (id) => (id === modal.id ? modal : null),
    querySelectorAll: () => [],
    activeElement: null,
    body: { children: [] },
    documentElement: { dataset: {} },
  };
  const prevWindow = globalThis.window;
  globalThis.window = {};
  try {
    const { closeModal } = await import('../../src/js/ui/modal.js');
    modal._mayClose = () => false;
    closeModal(modal.id);
    assert.equal(classes.has('hidden'), false, 'a vetoed close keeps the dialog and its draft');

    modal._mayClose = () => true;
    closeModal(modal.id);
    assert.equal(classes.has('hidden'), true, 'a confirmed/clean close hides the dialog');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('the Edit Profile dialog installs the veto and clears it after a save', () => {
  assert.match(profileSrc, /modal\._mayClose\s*=/, 'dismissals are gated by the veto');
  assert.match(
    profileSrc,
    /modal\._cleanDraft\s*=\s*profileDraftSnapshot\(/,
    'the fields shown on each open are snapshotted',
  );
  assert.match(profileSrc, /modal\._cleanDraft\s*=\s*null/, 'saved state is no longer dirty');
  assert.match(modalSrc, /modal\._mayClose\(\)/, 'closeModal asks every dialog veto');
});
