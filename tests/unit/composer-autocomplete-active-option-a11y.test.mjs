// Regression: the composer shares one <textarea> between the @mention and
// slash-command comboboxes, and both popups write role=combobox, aria-expanded,
// aria-controls and aria-activedescendant to that same element. The input
// handler used to call handleMentionInput() unconditionally and then call
// SlashCommands.hide() for every non-slash query. Typing "@ali" therefore left
// the mention list visible while the combobox announced aria-expanded=false
// with no active option. Drive exactly one popup per keystroke and hide the
// idle one before the active popup opens. Only scalar attributes are asserted.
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

const mentionsSrc = fs
  .readFileSync(new URL('../../src/js/mentions.js', import.meta.url), 'utf8')
  .replace(/^import .*$(\n|$)/gm, '');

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

function loadComposer() {
  const window = new Window({ url: 'https://plexichat.example' });
  const { document } = window;
  const members = [
    { id: '42', username: 'alice' },
    { id: '43', username: 'alicia' },
  ];
  const AppState = {
    currentServer: null,
    currentChannel: { channel_type: 'text' },
    currentUser: { id: 'me' },
    members: {},
    relationships: [],
    conversations: [],
    roles: {},
    pendingAttachments: [],
    replyingTo: null,
    editingMessage: null,
  };
  const quietConsole = { log() {}, warn() {}, error() {} };
  const noop = () => {};
  const syncTimeout = (fn) => { fn(); return 1; };

  // Load the real @mention autocomplete with a synchronous debounce so the
  // final combobox state is observable in the same tick as the input event.
  const runMentions = new Function(
    'window', 'document', 'AppState', 'getAuthenticatedMediaUrl',
    'getMentionableUsersView', 'invalidateMentionableUsers',
    'escapeHtml', 'escapeAttribute', 'sanitizeUrl', 'console',
    'getAvatarColor', 'setTimeout', 'clearTimeout',
    mentionsSrc,
  );
  const identity = (v) => String(v ?? '');
  runMentions(
    window, document, AppState,
    (url) => url || '',
    () => members,
    noop,
    identity, identity, identity,
    quietConsole,
    () => 'hsl(0 0% 50%)',
    syncTimeout, noop,
  );

  const runComposer = new Function(
    'window', 'document', 'AppState', 'PlexiAPI', 'console',
    'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
    'sendTypingIndicator', 'stopTypingIndicator',
    'openPollComposerGlobal', 'clearAttachmentPreviews',
    'renderAttachmentPreviews', 'queueAttachmentError', 'wireInviteCopy',
    'flagFieldError', 'clearFieldError',
    'SLASH_COMMANDS', 'SLASH_MODES', 'filterSlashCommands', 'getSlashPopupState',
    'initCreateChannelAnnouncer', 'announceCreateChannelError',
    'clearCreateChannelAnnouncement', 'createCreationDraftGuard',
    composerSrc + '\nreturn { setupComposerListeners };',
  );
  const api = runComposer(
    window, document, AppState,
    { uploadAttachment: async () => null },
    quietConsole,
    (fn) => { fn(); return 1; }, noop,
    syncTimeout, noop,
    noop, noop,
    noop, noop, noop, noop, noop,
    noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  );

  document.body.innerHTML =
    '<div id="composer-wrap"><textarea id="message-input"></textarea>' +
    '<form id="message-form"><button type="submit"></button></form></div>';
  window.escapeHtml = (s) => String(s ?? '');

  api.setupComposerListeners();
  const input = document.getElementById('message-input');
  input.getBoundingClientRect = () => ({
    left: 10, top: 10, right: 100, bottom: 30,
    width: 90, height: 20, x: 10, y: 10,
  });

  const type = (value) => {
    input.value = value;
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };

  return { document, input, type };
}

test('an @query leaves the mention combobox expanded with its active option', () => {
  const { document, input, type } = loadComposer();

  type('hey @ali');

  assert.equal(input.getAttribute('aria-expanded'), 'true',
    'the visible mention list is announced open');
  const activeId = input.getAttribute('aria-activedescendant');
  assert.ok(activeId, 'an active mention option is announced');
  assert.equal(document.getElementById(activeId)?.getAttribute('aria-selected'), 'true',
    'the announced option reports the selected state');
});

test('a slash query leaves the slash combobox expanded with its active option', () => {
  const { document, input, type } = loadComposer();

  type('/');

  assert.equal(input.getAttribute('aria-expanded'), 'true',
    'the visible slash list is announced open');
  const activeId = input.getAttribute('aria-activedescendant');
  assert.ok(activeId, 'an active slash option is announced');
  assert.equal(document.getElementById(activeId)?.getAttribute('aria-selected'), 'true',
    'the announced option reports the selected state');
});
