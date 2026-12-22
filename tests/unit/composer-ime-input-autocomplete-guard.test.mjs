// Regression: an IME composition fires an `input` event for every
// intermediate candidate with `isComposing=true`. The composer's input
// handler ran the slash-command / @mention detection on those half-composed
// strings, so typing Japanese, Chinese, Korean (or a macOS accent sequence)
// after "/" or "@" opened -- or retargeted -- a suggestion popup for a query
// the user had not committed yet. Only `keydown` checked composition; the
// input path must too, while the committed text after compositionend still
// drives autocomplete normally.
//
// Scalar assertions only (spy call list, popup presence, aria-expanded);
// no DOM diff.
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
  const mention = { isVisible: false, hide() { this.isVisible = false; } };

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

  // The composer delegates @mention detection to the global; record what the
  // input event asked it to search for instead of pulling in mentions.js.
  const mentionQueries = [];
  window.handleMentionInput = (input) => { mentionQueries.push(input.value); };

  api.setupComposerListeners();
  const input = document.getElementById('message-input');

  const type = (value, init = {}) => {
    input.value = value;
    const event = new window.InputEvent('input', {
      bubbles: true,
      cancelable: true,
      data: value.slice(-1),
      ...init,
    });
    input.dispatchEvent(event);
    return event;
  };

  return { document, input, type, mentionQueries };
}

test('input during IME composition does not open the slash command popup', () => {
  const { document, input, type } = loadComposer();
  type('/gi', { isComposing: true });
  // Compare a boolean, not the element itself: a failing assertion would
  // otherwise have the reporter serialise the whole happy-dom node.
  assert.equal(Boolean(document.getElementById('slash-command-menu')), false,
    'a composing "/gi" must not mount the slash command listbox');
  assert.notEqual(input.getAttribute('aria-expanded'), 'true',
    'the combobox is not announced as expanded for uncommitted text');
});

test('input during IME composition does not trigger the @mention autocomplete', () => {
  const { type, mentionQueries } = loadComposer();
  type('@al', { isComposing: true });
  assert.deepEqual(mentionQueries, [],
    'a composing "@al" must not start a mention search');
});

test('committed input after composition still drives both autocompletes', () => {
  const { document, input, type, mentionQueries } = loadComposer();

  type('@al', { isComposing: false });
  assert.deepEqual(mentionQueries, ['@al'],
    'the committed mention query reaches handleMentionInput');

  type('/gi', { isComposing: false });
  const menu = document.getElementById('slash-command-menu');
  assert.ok(menu, 'the committed slash query opens the listbox');
  assert.equal(input.getAttribute('aria-expanded'), 'true');
  assert.match(menu.textContent, /\/giphy/, 'the matching command is rendered');
});
