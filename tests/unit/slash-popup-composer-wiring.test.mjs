// Regression: the slash-command popup (including its "No commands found"
// empty state) was fully reachable code in theory but the composer's input
// handler never called SlashCommands.show(), so typing "/xyz" rendered nothing.
// This test drives the real composer input listener in a happy-dom document
// and asserts only scalar/boolean facts about the mounted popup (no DOM
// deep-diff). Each case builds a fresh document so no popup state can leak
// between "accounts" (account-switch isolation).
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
  // Imports are injected as Function arguments below so the module body can
  // run as a plain script the way the browser loads it.
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];?[ \t]*$/gm, '')
  .replace('export function setupComposerListeners()', 'function setupComposerListeners()');

function loadComposer() {
  const window = new Window({ url: 'https://plexichat.example' });
  const { document } = window;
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
    quietConsole,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop,
    noop, noop, noop, noop, noop,
    noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
    { isVisible: false, hide() {}, hasSelection() { return false; }, selectNext() {}, selectPrev() {}, confirmSelection() {} },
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
  const press = (key) => input.dispatchEvent(
    new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );
  const menu = () => document.getElementById('slash-command-menu');

  return { document, input, type, press, menu };
}

test('typing /xyz in the composer renders the "No commands found" popup', () => {
  const { type, menu } = loadComposer();

  type('/xyz');

  const popup = menu();
  assert.ok(popup, 'the slash popup is mounted in the document');
  assert.equal(popup.classList.contains('hidden'), false,
    'the popup is visible for an unmatched slash query');
  assert.equal(popup.textContent.includes('No commands found'), true,
    'the informational empty row is rendered');
  assert.equal(popup.querySelectorAll('.autocomplete-item').length, 0,
    'the empty state exposes no selectable rows (Enter/arrows stay with the composer)');
  assert.equal(popup.getAttribute('role') !== null ||
    popup.querySelector('[role="status"]') !== null, true,
    'the message is exposed as a status region');
});

test('typing / still opens the selectable command list', () => {
  const { type, menu } = loadComposer();

  type('/');

  const popup = menu();
  assert.ok(popup, 'the popup is mounted on a bare slash');
  assert.equal(popup.querySelectorAll('.autocomplete-item').length > 0, true,
    'matching commands are rendered as selectable rows');
  assert.equal(popup.textContent.includes('No commands found'), false,
    'the empty state is not shown when there are matches');
});

test('typing non-command text hides the popup (no stale empty row)', () => {
  const { type, menu } = loadComposer();

  type('/xyz');
  assert.equal(menu().textContent.includes('No commands found'), true,
    'empty state shown before the switch');
  type('hello world');
  assert.equal(menu().classList.contains('hidden'), true,
    'ordinary text closes the slash popup');
  type('/poll argument');
  assert.equal(menu().classList.contains('hidden'), true,
    'command arguments do not reopen a bogus "No commands found" state');
});

test('account-switch isolation: a fresh composer starts with no inherited popup', () => {
  const first = loadComposer();
  first.type('/xyz');
  assert.equal(first.menu().textContent.includes('No commands found'), true,
    'first account sees its own empty state');

  const second = loadComposer();
  assert.equal(second.menu(), null,
    'a fresh document has no slash popup carried over from the previous account');
  second.type('/sp');
  assert.equal(second.menu().textContent.includes('No commands found'), false,
    'the new account query is derived only from its own input');
});

test('Escape dismisses the "No commands found" empty state', () => {
  const { input, type, press, menu } = loadComposer();

  type('/xyz');
  assert.equal(menu().classList.contains('hidden'), false,
    'the informational row is visible before Escape');
  assert.equal(input.getAttribute('aria-expanded'), 'false',
    'the empty state leaves Enter/arrows with the composer');

  press('Escape');

  assert.equal(menu().classList.contains('hidden'), true,
    'Escape closes the informational row');
  assert.equal(input.getAttribute('aria-expanded'), 'false',
    'aria-expanded stays false after dismissal');
});
