// Regression: the composer formatting toolbar only ever inserted markers.
// Clicking Bold twice produced ****text****, and clicking it on text that
// was already bold nested another pair, because the click handler had no
// toggle-off path. A matching pair is now removed when the selection (or
// the text around it) already carries the markers.
//
// Scalar/string assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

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
    ['bold', 'italic', 'strike'], { HIDDEN: 'hidden', EMPTY: 'empty', RESULTS: 'results' },
    () => [], () => ({ mode: 'hidden', results: [] }),
    mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  );

  document.body.innerHTML =
    '<div id="composer-wrap"><textarea id="message-input"></textarea>' +
    '<form id="message-form"><button type="submit"></button>' +
    '<div class="composer">' +
    '<button type="button" class="fmt-btn" data-fmt="bold"></button>' +
    '<button type="button" class="fmt-btn" data-fmt="italic"></button>' +
    '<button type="button" class="fmt-btn" data-fmt="strike"></button>' +
    '</div></form></div>';
  window.escapeHtml = (s) => String(s ?? '');
  window.handleMentionInput = noop;

  api.setupComposerListeners();
  const input = document.getElementById('message-input');
  const click = (fmt) => {
    const btn = document.querySelector(`.fmt-btn[data-fmt="${fmt}"]`);
    btn.dispatchEvent(new window.Event('click', { bubbles: true }));
  };
  return { input, click };
}

test('clicking Bold twice removes the markers instead of nesting them', () => {
  const { input, click } = loadComposer();
  input.value = 'hello';
  input.setSelectionRange(0, 5);

  click('bold');
  assert.equal(input.value, '**hello**', 'the first click wraps the selection');

  click('bold');
  assert.equal(input.value, 'hello', 'the second click toggles the markers off');
  assert.equal(input.selectionStart, 0);
  assert.equal(input.selectionEnd, 5);
});

test('Bold on a selection inside existing markers unwraps them', () => {
  const { input, click } = loadComposer();
  input.value = '**hello**';
  input.setSelectionRange(2, 7);

  click('bold');
  assert.equal(input.value, 'hello');
  assert.equal(input.selectionStart, 0);
  assert.equal(input.selectionEnd, 5);
});

test('Italic does not consume one star of Bold', () => {
  const { input, click } = loadComposer();
  input.value = '**hello**';
  input.setSelectionRange(2, 7);

  click('italic');
  assert.equal(input.value, '***hello***', 'italic wraps instead of half-unwrapping bold');
  assert.equal(input.selectionStart, 3);
  assert.equal(input.selectionEnd, 8);
});

test('Strikethrough toggles off as well', () => {
  const { input, click } = loadComposer();
  input.value = 'gone';
  input.setSelectionRange(0, 4);

  click('strike');
  assert.equal(input.value, '~~gone~~');
  click('strike');
  assert.equal(input.value, 'gone');
});
