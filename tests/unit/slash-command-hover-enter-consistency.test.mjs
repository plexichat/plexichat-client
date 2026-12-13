// Regression: hovering a slash-command row styled it like the active row
// (.autocomplete-item:hover shares the .selected background in messages.css)
// and clicking that row invoked it, but hover never moved selectedIndex.
// aria-selected / aria-activedescendant stayed on the keyboard-selected row,
// so pressing Enter after hovering a different row confirmed the stale
// keyboard selection instead of the row under the cursor -- Enter and click
// disagreed, and the hovered selection was conveyed by colour only. The
// @mention popup already syncs mouseenter -> selectedIndex/updateSelection();
// the slash popup now does the same.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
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
    'validateSlowmode',
    'SLASH_COMMANDS', 'SLASH_MODES', 'filterSlashCommands', 'getSlashPopupState',
    'initCreateChannelAnnouncer', 'announceCreateChannelError',
    'clearCreateChannelAnnouncement', 'createCreationDraftGuard',
    'MentionAutocomplete', 'flagFieldError', 'clearFieldError',
    composerSrc + '\nreturn { setupComposerListeners };',
  );
  const api = run(
    window, document, AppState,
    { uploadAttachment: async () => null },
    quietConsole,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop,
    noop, noop, noop, noop, noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
    { isVisible: false, hide() {}, hasSelection() { return false; },
      selectNext() {}, selectPrev() {}, confirmSelection() {} },
    noop, noop,
  );

  document.body.innerHTML =
    '<div id="composer-wrap"><textarea id="message-input"></textarea>' +
    '<form id="message-form"><button type="submit"></button></form></div>';
  window.escapeHtml = (s) => String(s ?? '');
  window.handleMentionInput = noop;

  api.setupComposerListeners();
  const input = document.getElementById('message-input');
  input.focus = noop;

  const type = (value) => {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const press = (key) => input.dispatchEvent(
    new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );
  const options = () => [...document.querySelectorAll('#slash-command-menu .autocomplete-item')];

  return { window, document, input, type, press, options };
}

test('hovering a slash row moves the active option (aria + class), not colour only', () => {
  const { window, input, type, options } = loadComposer();

  type('/s');
  const rows = options();
  // `/s` also matches the later /snippets command; what matters here is that a
  // non-first match can take the selection.
  assert.ok(rows.length >= 2, '/s matches /spoiler and /shrug');
  assert.equal(input.getAttribute('aria-activedescendant'), rows[0].id,
    'keyboard selection starts on the first row');

  rows[1].dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));

  assert.equal(input.getAttribute('aria-activedescendant'), rows[1].id,
    'aria-activedescendant follows the hovered row');
  assert.equal(rows[1].getAttribute('aria-selected'), 'true',
    'the hovered row reports aria-selected=true');
  assert.equal(rows[0].getAttribute('aria-selected'), 'false',
    'the previously selected row reports aria-selected=false');
  assert.equal(rows[1].classList.contains('selected'), true,
    'the hovered row carries the selected class');
  assert.equal(rows[0].classList.contains('selected'), false,
    'the previously selected row loses the selected class');
});

test('Enter after hovering a slash row confirms that row, matching click', () => {
  const { window, input, type, press, options } = loadComposer();

  type('/s');
  const rows = options();
  const shrug = rows.findIndex((row) => row.textContent.includes('/shrug'));
  assert.ok(rows.length >= 2 && shrug > 0, '/s lists /shrug after another match');

  rows[shrug].dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
  press('Enter');

  assert.equal(input.value, '/shrug ',
    'Enter confirms the hovered row (/shrug), the same command a click on it would invoke');
});
