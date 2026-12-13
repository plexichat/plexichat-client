// Regression: the @mention suggestion list was wired as an ARIA combobox
// (N1814), but the slash-command dropdown triggered by "/" in the composer
// still had no listbox semantics at all: the focused input carried no
// role=combobox / aria-expanded / aria-controls / aria-autocomplete, and the
// rendered rows had no role=option / aria-selected / stable ids / active
// descendant tracking. Screen-reader users got no announcement that the
// command list opened and no way to know which row was highlighted.
// This pins the same combobox/listbox contract on the slash-command path,
// asserting only scalar/boolean facts (no DOM deep-diff).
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

test('the composer input is a combobox controlling the slash command listbox', () => {
  const { input, type, menu } = loadComposer();

  type('/');

  const popup = menu();
  assert.ok(popup, 'the slash popup is mounted in the document');
  assert.equal(popup.getAttribute('role'), 'listbox', 'the popup is a listbox');
  assert.equal(input.getAttribute('role'), 'combobox', 'the focused input is a combobox');
  assert.equal(input.getAttribute('aria-autocomplete'), 'list', 'it announces list autocomplete');
  assert.equal(input.getAttribute('aria-expanded'), 'true', 'the popup is announced open');
  assert.equal(input.getAttribute('aria-controls'), popup.id, 'aria-controls points at the listbox');
});

test('the highlighted command option has a stable id tracked by aria-activedescendant', () => {
  const { document, input, type, press } = loadComposer();

  type('/');

  const options = [...document.querySelectorAll('#slash-command-menu .autocomplete-item')];
  assert.equal(options.length > 0, true, 'matching commands render selectable options');
  for (const option of options) {
    assert.ok(option.id, 'every option has a stable id');
    assert.equal(option.getAttribute('role'), 'option', 'the row is an option');
    assert.ok(['true', 'false'].includes(option.getAttribute('aria-selected')),
      'each row reports an explicit aria-selected state');
  }
  assert.equal(options[0].getAttribute('aria-selected'), 'true', 'the highlighted row reports true');
  assert.equal(input.getAttribute('aria-activedescendant'), options[0].id,
    'aria-activedescendant starts on the highlighted row');

  press('ArrowDown');
  assert.equal(input.getAttribute('aria-activedescendant'), options[1].id,
    'aria-activedescendant follows the arrow-key highlight');
  assert.equal(options[0].getAttribute('aria-selected'), 'false');
  assert.equal(options[1].getAttribute('aria-selected'), 'true');
});

test('hiding the slash popup closes the combobox and clears the active option', () => {
  const { input, type, press, menu } = loadComposer();

  type('/');
  assert.equal(input.getAttribute('aria-expanded'), 'true');

  press('Escape');

  assert.equal(input.getAttribute('aria-expanded'), 'false', 'aria-expanded reflects the closed popup');
  assert.equal(input.hasAttribute('aria-activedescendant'), false,
    'no stale active option is announced when the popup is closed');
  assert.equal(menu().classList.contains('hidden'), true, 'the popup is hidden');
});

test('arrow-key selection scrolls the active slash option into view (block: nearest)', () => {
  const { document: doc, input, type, press } = loadComposer();

  type('/');
  const options = [...doc.querySelectorAll('#slash-command-menu .autocomplete-item')];
  assert.ok(options.length > 1, 'more than one selectable row is rendered');

  const calls = [];
  const proto = Object.getPrototypeOf(options[0]);
  const original = proto.scrollIntoView;
  proto.scrollIntoView = function (arg) { calls.push({ node: this, arg }); };
  try {
    input.focus();

    press('ArrowDown');
    assert.equal(calls.length, 1, 'one scroll-into-view call on selection change');
    assert.deepEqual(calls[0].arg, { block: 'nearest' });
    assert.equal(calls[0].node.id, options[1].id, 'the newly active option is scrolled');
    assert.equal(calls[0].node.id, input.getAttribute('aria-activedescendant'),
      'aria-activedescendant stays synced with the scrolled option');
    assert.ok(doc.activeElement === input, 'focus stays in the composer input');
  } finally {
    proto.scrollIntoView = original;
  }
});
