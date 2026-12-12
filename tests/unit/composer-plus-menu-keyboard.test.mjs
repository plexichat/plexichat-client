// Regression: the composer "+" button (Create / Attach File menu) opened only
// from pointerdown/mousedown. Keyboard activation of a <button> dispatches a
// click with detail 0 and no pointer events, and the click handler swallowed
// it, so Enter/Space on the focused button did nothing and keyboard users
// could not reach "Attach File" (the paperclip button is display:none).
//
// Scalar assertions only (menu show count, item label presence); no DOM diff.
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
  const showCalls = [];
  window.ContextMenu = {
    show(x, y, items) {
      showCalls.push({ x, y, items });
    },
  };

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
    '<button type="button" id="special-create-btn"></button>' +
    '<form id="message-form"><button type="submit"></button></form></div>';
  window.escapeHtml = (s) => String(s ?? '');
  window.handleMentionInput = noop;

  api.setupComposerListeners();

  const button = document.getElementById('special-create-btn');
  const click = (detail) => {
    const event = new window.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail,
    });
    button.dispatchEvent(event);
    return event;
  };
  const pointerdown = () => {
    const event = new window.Event('pointerdown', {
      bubbles: true,
      cancelable: true,
    });
    button.dispatchEvent(event);
    return event;
  };

  return { click, pointerdown, showCalls };
}

test('a keyboard click (detail 0) opens the Create/Attach menu', () => {
  const { click, showCalls } = loadComposer();
  click(0);
  assert.equal(showCalls.length, 1, 'Enter/Space must open the menu once');
  const labels = showCalls[0].items.map((item) => item.label);
  assert.equal(labels.includes('Attach File'), true, 'the menu still offers Attach File');
});

test('a pointer press still opens the menu and its click does not reopen it', () => {
  const { click, pointerdown, showCalls } = loadComposer();
  pointerdown();
  assert.equal(showCalls.length, 1, 'pointerdown opens the menu');
  click(1);
  assert.equal(showCalls.length, 1, 'the compatibility click must not open a second menu');
});
