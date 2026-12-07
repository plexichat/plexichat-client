// Usability regression: eight self-managed role="dialog" feature dialogs
// (Bookmarks, Edit Profile, Forward, Report, Create Thread, Scheduled,
// Onboarding Presets, Push) bypassed the shared openModal/closeModal stack, so
// the central Escape and Tab handlers never applied to them. They now route
// through the stack; their local Escape listeners defer to the central handler
// once setupModalCloseHandlers() has run, while still dismissing the dialog in
// hosts/tests that open it directly.
//
// Assertions are deliberately scalar (ids, class flags, focus identity and
// source snippets) so no happy-dom DOM object is ever deep-diffed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Event = win.Event;

globalThis.AppState = {
  currentChannel: { id: 'chan-1' },
  currentUser: { id: 'user-1' },
  currentServer: {},
  servers: [],
  channels: {},
};
win.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
  listBookmarks: async () => ({ bookmarks: [] }),
  getDMChannels: async () => [],
  getUserProfile: async () => ({ profile: {} }),
  listScheduledMessages: async () => ({ scheduled_messages: [] }),
  listOnboardingPresets: async () => ({ presets: [] }),
  listPushTokens: async () => ({ tokens: [] }),
};
win.PlexiAPI = globalThis.PlexiAPI;
globalThis.showToast = () => {};
win.showToast = globalThis.showToast;
globalThis.renderLoadingBlock = () => '<div class="skeleton-loading-overlay">Loading...</div>';
win.renderLoadingBlock = globalThis.renderLoadingBlock;

const { closeModal, setupModalCloseHandlers } = await import(
  '../../src/js/ui/modal.js'
);
const { showBookmarksModal } = await import('../../src/js/features/bookmarks.js');
const { showEditProfileModal } = await import('../../src/js/features/profile.js');
const { showForwardModal } = await import('../../src/js/features/forward.js');
const { showEnhancedReportModal } = await import('../../src/js/features/reports.js');
const { showCreateThreadModal } = await import('../../src/js/features/thread.js');
const { showScheduledMessagesModal } = await import('../../src/js/features/scheduled.js');
const { showOnboardingPresets } = await import('../../src/js/features/onboarding.js');
const { showPushSettingsModal } = await import('../../src/js/features/push.js');

const DIALOGS = [
  ['bookmarks.js', 'bookmarks-modal', showBookmarksModal],
  ['profile.js', 'edit-profile-modal', showEditProfileModal],
  ['forward.js', 'forward-modal', () => showForwardModal({ id: 'm1', author_username: 'u', content: 'c' })],
  ['reports.js', 'enhanced-report-modal', () => showEnhancedReportModal({ id: 'm1' })],
  ['thread.js', 'create-thread-modal', showCreateThreadModal],
  ['scheduled.js', 'scheduled-messages-modal', showScheduledMessagesModal],
  ['onboarding.js', 'onboarding-presets-modal', () => showOnboardingPresets('srv-1')],
  ['push.js', 'push-settings-modal', showPushSettingsModal],
];

function closeAll() {
  for (const [, id] of DIALOGS) closeModal(id);
}

function pressKey(key) {
  const target = document.activeElement || document.body;
  target.dispatchEvent(new win.KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  }));
}

test('all eight dialogs import and call the shared modal-stack helpers', () => {
  for (const [file, id] of DIALOGS) {
    const src = readFileSync(new URL(`../../src/js/features/${file}`, import.meta.url), 'utf8');
    assert.match(
      src,
      /import \{ openModal, closeModal \} from ['"]\.\.\/ui\/modal\.js['"]/,
      `${file} imports the shared helpers`,
    );
    assert.match(src, new RegExp(`openModal\\(['"]${id}['"]\\)`), `${file} opens via openModal`);
    assert.match(src, new RegExp(`closeModal\\(['"]${id}['"]\\)`), `${file} closes via closeModal`);
  }
});

test('each dialog is in the stack: central Tab containment and Escape work', async () => {
  setupModalCloseHandlers();
  assert.equal(document.documentElement.dataset.modalCloseHandlersBound, 'true');

  for (const [, id, open] of DIALOGS) {
    closeAll();
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = id;
    document.body.appendChild(trigger);
    trigger.focus();

    await open();

    const modal = document.getElementById(id);
    assert.ok(modal, `${id} exists`);
    assert.equal(modal.classList.contains('hidden'), false, `${id} is visible`);

    // The central Tab handler only sees stacked dialogs. Focus must remain
    // inside the dialog after a Tab press.
    pressKey('Tab');
    assert.equal(modal.contains(document.activeElement), true, `${id} contains focus after Tab`);

    // With the central handlers bound, the dialogs' own Escape listeners defer
    // to them, so Escape closing this dialog proves it is on the stack.
    pressKey('Escape');
    assert.equal(modal.classList.contains('hidden'), true, `central Escape closes ${id}`);
    assert.equal(document.activeElement === trigger, true, `${id} restores opener focus`);
    trigger.remove();
  }
  closeAll();
});

test('central Escape closes only the topmost stacked dialog', async () => {
  closeAll();
  setupModalCloseHandlers();

  await showCreateThreadModal();
  await showEnhancedReportModal();
  const thread = document.getElementById('create-thread-modal');
  const report = document.getElementById('enhanced-report-modal');
  assert.equal(thread.classList.contains('hidden'), false);
  assert.equal(report.classList.contains('hidden'), false);

  pressKey('Escape');

  assert.equal(report.classList.contains('hidden'), true, 'topmost dialog closes');
  assert.equal(thread.classList.contains('hidden'), false, 'dialog below stays open');
  closeAll();
});

test('Thread and Profile dialogs focus their primary control on open', async () => {
  closeAll();

  await showCreateThreadModal();
  assert.equal(document.activeElement?.id, 'thread-name-input');
  closeModal('create-thread-modal');

  await showEditProfileModal();
  assert.equal(document.activeElement?.id, 'profile-bio');
  closeModal('edit-profile-modal');
});
