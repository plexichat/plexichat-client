// Regression: Enter in the composer sends the message unconditionally
// (listeners-composer.js maps Enter -> messageForm.requestSubmit()), with no
// check for an active IME composition. A user typing Japanese, Chinese,
// Korean, or a macOS accent sequence presses Enter to commit the candidate and
// the half-composed text is sent instead. The legacy keyCode 229 signal covers
// browsers that process IME input without setting isComposing.
//
// Scalar assertions only (submit call count, defaultPrevented); no DOM diff.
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
  window.handleMentionInput = noop;

  let submits = 0;
  const form = document.getElementById('message-form');
  form.requestSubmit = () => { submits += 1; };

  api.setupComposerListeners();
  const input = document.getElementById('message-input');

  const pressEnter = (init) => {
    const event = new window.KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      ...init,
    });
    input.dispatchEvent(event);
    return event;
  };

  return { pressEnter, submits: () => submits };
}

test('Enter during IME composition does not send the message', () => {
  const { pressEnter, submits } = loadComposer();
  const event = pressEnter({ isComposing: true });
  assert.equal(submits(), 0, 'a composition-confirming Enter must not submit the composer');
  assert.equal(event.defaultPrevented, false, 'the IME must still receive the Enter to commit the candidate');
});

test('Enter with the legacy IME keyCode 229 does not send the message', () => {
  const { pressEnter, submits } = loadComposer();
  pressEnter({ keyCode: 229 });
  assert.equal(submits(), 0, 'keyCode 229 marks IME processing even when isComposing is unset');
});

test('a plain Enter still sends the message', () => {
  const { pressEnter, submits } = loadComposer();
  pressEnter({});
  assert.equal(submits(), 1, 'the non-composing Enter send path is unchanged');
});
