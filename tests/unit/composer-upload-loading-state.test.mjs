// Regression: the composer mounts an inline "Uploading N file(s)..." indicator
// while attachments are uploaded, and removes it on every failed path (empty
// upload batch, refused message). On the SUCCESS path, however, it was never
// removed, so a completed send left a stale spinner pinned under the composer
// forever — a loading state that never ended. This drives the real submit
// handler under happy-dom with a deferred send and asserts only scalar /
// attribute state (element presence, `disabled`, `aria-busy`, draft text).
// No happy-dom DOM deep-diff.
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

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

// Wait for the async submit chain to advance past its awaits.
const settle = async () => { await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); };

function makeHarness({ sendImpl, uploadImpl }) {
  const win = new Window({ url: 'https://plexichat.example' });
  const AppState = {
    currentServer: null,
    currentUser: { id: 'me' },
    currentChannel: { id: 'c1', channel_type: 'text' },
    messages: {}, members: {}, relationships: [], conversations: [], roles: {},
    pendingAttachments: [{ name: 'a.txt' }, { name: 'b.txt' }],
    replyingTo: null, editingMessage: null,
  };

  const calls = { uploads: 0, sends: 0, clearedPreviews: 0, toasts: [] };
  win.AppState = AppState;
  win.PlexiAPI = {
    uploadAttachment: async (...args) => { calls.uploads += 1; return uploadImpl(...args); },
  };
  win.sendMessage = async (...args) => { calls.sends += 1; return sendImpl(...args); };
  win.showToast = (message, type) => calls.toasts.push([String(message), type]);
  win.renderInlineLoading = (label) => `<span class="spinner"></span>${label}`;

  win.document.body.innerHTML =
    '<div id="attachment-preview-container"></div>' +
    '<form id="message-form">' +
      '<textarea id="message-input"></textarea>' +
      '<button type="submit" class="send-btn">Send</button>' +
    '</form>';

  const noop = () => {};
  const quiet = { log() {}, warn() {}, error() {} };
  const mention = { isVisible: false, hide() {}, hasSelection() { return false; } };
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
    composerSrc + '\nreturn { setupComposerListeners };',
  );
  run(
    win, win.document, AppState, win.PlexiAPI, quiet,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop, noop,
    () => { calls.clearedPreviews += 1; }, noop, noop, noop, noop, noop,
    noop, noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
    mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  ).setupComposerListeners();

  return { win, AppState, calls };
}

test('a successful attachment send removes the inline loading indicator', async () => {
  const gate = deferred();
  const h = makeHarness({
    uploadImpl: async () => ({ id: 'f1', url: '/f1', content_type: 'text/plain', size: 3, hash: 'h' }),
    sendImpl: () => gate.promise,
  });

  const input = h.win.document.getElementById('message-input');
  const button = h.win.document.querySelector('.send-btn');
  input.value = 'hello';
  h.win.document.getElementById('message-form').dispatchEvent(
    new h.win.Event('submit', { bubbles: true, cancelable: true }),
  );

  await settle();
  assert.equal(h.calls.uploads, 2, 'both attachments are uploaded');
  assert.equal(h.calls.sends, 1, 'the message is sent after the uploads');
  // Loading / disabled state is live while the send is in flight.
  assert.equal(h.win.document.getElementById('attachment-upload-status') !== null, true,
    'the inline loading indicator is mounted while the send is pending');
  assert.equal(button.disabled, true, 'the send button is disabled while busy');
  assert.equal(input.getAttribute('aria-busy'), 'true', 'the textarea advertises busy');

  gate.resolve({ id: 'm1' });
  await settle();

  // The stale-spinner regression: on success the indicator used to stay.
  assert.equal(h.win.document.getElementById('attachment-upload-status') === null, true,
    'the inline loading indicator is removed after a successful send');
  assert.equal(h.calls.clearedPreviews, 1, 'attachment previews are cleared after success');
  assert.equal(input.value, '', 'the draft is cleared after a successful send');
  assert.equal(AppStatePending(h) === false, true, 'the attachment queue is emptied after success');
  assert.equal(button.disabled, false, 'the send button is re-enabled after success');
  assert.equal(input.getAttribute('aria-busy'), 'false', 'the textarea leaves the busy state');
});

function AppStatePending(h) {
  return h.AppState.pendingAttachments.length > 0;
}

test('a refused message leaves the draft intact and clears the indicator', async () => {
  const h = makeHarness({
    uploadImpl: async () => ({ id: 'f1', url: '/f1', content_type: 'text/plain', size: 3, hash: 'h' }),
    sendImpl: async () => null,
  });

  const input = h.win.document.getElementById('message-input');
  input.value = 'retry me';
  h.win.document.getElementById('message-form').dispatchEvent(
    new h.win.Event('submit', { bubbles: true, cancelable: true }),
  );
  await settle();

  assert.equal(h.win.document.getElementById('attachment-upload-status') === null, true,
    'the indicator is removed on a refused send');
  assert.equal(input.value, 'retry me', 'the draft is kept so the user can retry');
  assert.equal(AppStatePending(h) === true, true, 'the attachment queue is kept for retry');
  assert.equal(h.win.document.querySelector('.send-btn').disabled, false,
    'the send button is re-enabled after a refused send');
});
