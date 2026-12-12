// Regression: the edit indicator had no Enter/Escape hint; Escape in the
// composer cleared only AppState/input, leaving the .edit-indicator DOM and the
// form's `editing` class behind, and neither cancel nor save restored focus to
// the message row. Scalar/boolean/text assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const {
  SLASH_COMMANDS,
  SLASH_MODES,
  filterSlashCommands,
  getSlashPopupState,
} = await import('../../src/js/app/slash-commands.js');

// listeners-composer.js imports the slowmode constants from
// ./slowmode-validate.js; this harness strips import lines before evaluating
// the module body, so the eval'd function resolves them as free identifiers.
// Bind the real module values (not copies) where that resolution looks.
const slowmode = await import('../../src/js/app/slowmode-validate.js');
Object.assign(globalThis, {
  SLOWMODE_CUSTOM: slowmode.SLOWMODE_CUSTOM,
  SLOWMODE_DEFAULT: slowmode.SLOWMODE_DEFAULT,
  SLOWMODE_PRESETS: slowmode.SLOWMODE_PRESETS,
});

const composerSrc = fs
  .readFileSync(new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];?[ \t]*$/gm, '')
  .replace('export function setupComposerListeners()', 'function setupComposerListeners()');

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const AppState = {
  currentServer: null,
  currentUser: { id: 'me' },
  currentChannel: { id: 'c1', channel_type: 'text' },
  messages: {},
  members: {}, relationships: [], conversations: [], roles: {},
  pendingAttachments: [], replyingTo: null, editingMessage: null,
};
globalThis.AppState = AppState;
win.AppState = AppState;

// The bridge IIFE bails out unless these are present.
win.MessageState = {};
win.MessageUI = {};
win.MessageScroller = {};
await import('../../src/js/messages.js');

function setMarkup() {
  win.document.body.innerHTML =
    '<div id="message-input-container">' +
      '<div class="message" data-message-id="m1" tabindex="0">row</div>' +
      '<form id="message-form"><textarea id="message-input"></textarea></form>' +
    '</div>';
}

function loadComposer() {
  const quietConsole = { log() {}, warn() {}, error() {} };
  const noop = () => {};
  const mention = { isVisible: false, hide() {}, hasSelection() { return false; } };
  // composerSrc is evaluated with every import stripped, so each dependency
  // that setup() reaches must be supplied here. The creation-error announcer
  // is initialised on every setup; stub it (and the draft-guard/invite-error
  // helpers) without touching the real Escape/cancel wiring under test.
  const noopGuard = () => ({ markDirty: noop, mayClose: () => true });
  const run = new Function(
    'window', 'document', 'AppState', 'PlexiAPI', 'console',
    'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
    'sendTypingIndicator', 'stopTypingIndicator',
    'openPollComposerGlobal', 'clearAttachmentPreviews',
    'renderAttachmentPreviews', 'queueAttachmentError', 'wireInviteCopy',
    'flagFieldError', 'clearFieldError',
    'saveDraft', 'clearDraft', 'validateSlowmode',
    'SLASH_COMMANDS', 'SLASH_MODES', 'filterSlashCommands', 'getSlashPopupState',
    'MentionAutocomplete',
    'initCreateChannelAnnouncer', 'announceCreateChannelError',
    'clearCreateChannelAnnouncement', 'createCreationDraftGuard',
    'describeInviteError', 'takeJoinError',
    composerSrc + '\nreturn { setupComposerListeners };',
  );
  run(
    win, win.document, AppState,
    { uploadAttachment: async () => null },
    quietConsole,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop, noop, noop, noop, noop, noop, noop, noop, noop,
    noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
    mention,
    noop, noop, noop, noopGuard,
    (error) => String(error?.message ?? error ?? ''), () => null,
  ).setupComposerListeners();
  win.escapeHtml = (s) => String(s ?? '');
  win.handleMentionInput = noop;
}

function focusSpyOnRow() {
  const row = win.document.querySelector('.message');
  row.tabIndex = 0;
  row.focus();
  let calls = 0;
  const realFocus = row.focus.bind(row);
  row.focus = () => { calls += 1; realFocus(); };
  return { row, focusCalls: () => calls };
}

function pressEscape() {
  win.document.getElementById('message-input').dispatchEvent(
    new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
}

test('the edit indicator shows the shortcuts and cancel fully tears down', () => {
  setMarkup();
  const { row, focusCalls } = focusSpyOnRow();
  assert.ok(win.document.activeElement === row, 'setup: the row is focused');

  win.startEditMessage({ id: 'm1', content: 'original' });
  const input = win.document.getElementById('message-input');
  const form = win.document.getElementById('message-form');
  const indicator = win.document.querySelector('.edit-indicator');

  assert.equal(input.value, 'original');
  assert.equal(input.dataset.editId, 'm1');
  assert.equal(form.classList.contains('editing'), true);
  assert.equal(indicator !== null, true);
  assert.match(indicator.textContent, /Enter to save/, 'Enter shortcut is hinted');
  assert.match(indicator.textContent, /Esc to cancel/, 'Escape shortcut is hinted');
  assert.equal(indicator.getAttribute('role'), 'status', 'the hint is a live status region');

  win.cancelEdit();

  assert.equal(AppState.editingMessage, null);
  assert.equal(input.value, '');
  assert.equal(input.dataset.editId, undefined);
  assert.equal(form.classList.contains('editing'), false);
  assert.equal(win.document.querySelector('.edit-indicator'), null, 'the indicator DOM is removed');
  assert.equal(focusCalls(), 1, 'focus returns to the message row');
  assert.ok(win.document.activeElement === row);
});

test('composer Escape delegates to cancelEdit and restores focus', () => {
  setMarkup();
  loadComposer();
  const { row, focusCalls } = focusSpyOnRow();

  win.startEditMessage({ id: 'm1', content: 'draft' });
  const input = win.document.getElementById('message-input');
  input.focus();
  assert.equal(win.document.querySelector('.edit-indicator') !== null, true);
  assert.equal(AppState.editingMessage?.id, 'm1');

  pressEscape();

  assert.equal(AppState.editingMessage, null);
  assert.equal(input.value, '');
  assert.equal(input.dataset.editId, undefined);
  assert.equal(win.document.getElementById('message-form').classList.contains('editing'), false,
    'the form no longer claims to be editing');
  assert.equal(win.document.querySelector('.edit-indicator'), null,
    'the orphan indicator is gone after Escape');
  assert.equal(focusCalls(), 1, 'Escape restores focus to the message row');
  assert.ok(win.document.activeElement === row);
});

test('edit start and cancel both request a composer remeasure', () => {
  setMarkup();
  const input = win.document.getElementById('message-input');
  let resizes = 0;
  input.addEventListener('composer:resize', () => { resizes += 1; });

  win.startEditMessage({ id: 'm1', content: 'one\ntwo\nthree' });
  assert.equal(resizes, 1,
    'restoring a message into the textarea is programmatic: its height must be remeasured');

  win.cancelEdit();
  assert.equal(resizes, 2,
    'clearing the textarea on cancel must shrink the composer back');
});
