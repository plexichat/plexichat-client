// Regression: neither the slash-command nor the @mention suggestion list is
// dismissed when the composer textarea loses focus. Both popups leave
// `isVisible = true` and stay mounted, so a user who tabs away and later
// returns to the input has their Enter/Tab swallowed to confirm a stale
// selection instead of sending the message. The fix attaches a `blur`
// listener to the composer that hides both lists (deferred briefly so a click
// on a suggestion row can still land first).
//
// Scalar/boolean assertions only; no happy-dom DOM deep-diff.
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

function loadComposer() {
  const window = new Window({ url: 'https://plexichat.example' });
  const { document } = window;
  const AppState = {
    currentServer: null,
    currentChannel: { channel_type: 'text' },
    currentUser: { id: 'me' },
    members: {}, relationships: [], conversations: [], roles: {},
    pendingAttachments: [], replyingTo: null, editingMessage: null,
  };
  // Track whether the blur handler asks the mention list to hide.
  const mention = { isVisible: false, hideCalls: 0, hide() { this.hideCalls += 1; this.isVisible = false; } };

  const noop = () => {};
  const run = new Function(
    'window', 'document', 'AppState', 'PlexiAPI', 'console',
    'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
    'sendTypingIndicator', 'stopTypingIndicator',
    'openPollComposerGlobal', 'clearAttachmentPreviews',
    'renderAttachmentPreviews', 'queueAttachmentError', 'wireInviteCopy',
    'flagFieldError', 'clearFieldError',
    'SLASH_COMMANDS', 'SLASH_MODES', 'filterSlashCommands', 'getSlashPopupState',
    'MentionAutocomplete',
    'initCreateChannelAnnouncer', 'announceCreateChannelError',
    'clearCreateChannelAnnouncement', 'createCreationDraftGuard',
    composerSrc + '\nreturn { setupComposerListeners };',
  );
  const api = run(
    window, document, AppState,
    { uploadAttachment: async () => null },
    { log() {}, warn() {}, error() {} },
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop, noop, noop, noop, noop, noop,
    noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
    mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  );

  document.body.innerHTML =
    '<div id="composer-wrap"><textarea id="message-input"></textarea>' +
    '<form id="message-form"><button type="submit"></button></form></div>';
  window.escapeHtml = (s) => String(s ?? '');
  window.handleMentionInput = noop;

  api.setupComposerListeners();
  const input = document.getElementById('message-input');
  const type = (value) => {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };

  return {
    window, document, input, type, mention,
    menu: () => document.getElementById('slash-command-menu'),
  };
}

test('blurring the composer dismisses the slash suggestion list', () => {
  const { window, input, type, menu } = loadComposer();

  type('/sp');
  assert.equal(menu().classList.contains('hidden'), false,
    'the slash popup is visible while the query is active');

  input.dispatchEvent(new window.Event('blur', { bubbles: false }));

  assert.equal(menu().classList.contains('hidden'), true,
    'the slash popup is dismissed when the composer loses focus');
});

test('blurring the composer also dismisses the mention suggestion list', () => {
  const { window, input, mention } = loadComposer();

  mention.isVisible = true;
  input.dispatchEvent(new window.Event('blur', { bubbles: false }));

  assert.equal(mention.hideCalls > 0, true,
    'the mention list is told to hide on composer blur');
  assert.equal(mention.isVisible, false,
    'the mention list is inactive after blur');
});
