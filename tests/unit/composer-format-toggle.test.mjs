// Regression: the composer formatting toolbar only ever inserted markers.
// Clicking Bold twice produced ****text****, and clicking it on text that
// was already bold nested another pair, because the click handler had no
// toggle-off path. A matching pair is now removed when the selection (or
// the text around it) already carries the markers.
//
// The inserts use setRangeText(), which fires no `input` event. Without a
// `composer:resize` notification the auto-growing textarea and the
// character-limit counter kept describing the pre-insert value until the
// next keystroke; every mutation path now requests a remeasure.
//
// Scalar/string assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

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
    '<button type="button" class="fmt-btn" data-fmt="ol"></button>' +
    '<button type="button" class="fmt-btn" data-fmt="ul"></button>' +
    '</div></form></div>';
  window.escapeHtml = (s) => String(s ?? '');
  window.handleMentionInput = noop;

  api.setupComposerListeners();
  const input = document.getElementById('message-input');
  let resizeRequests = 0;
  input.addEventListener('composer:resize', () => { resizeRequests += 1; });
  const click = (fmt) => {
    const btn = document.querySelector(`.fmt-btn[data-fmt="${fmt}"]`);
    btn.dispatchEvent(new window.Event('click', { bubbles: true }));
  };
  return { input, click, resizeRequests: () => resizeRequests };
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

test('formatting inserts request a composer remeasure', () => {
  const { input, click, resizeRequests } = loadComposer();
  input.value = 'hello';
  input.setSelectionRange(0, 5);

  click('bold');
  assert.equal(resizeRequests(), 1, 'the wrap path must notify auto-grow and the counter');

  click('bold');
  assert.equal(resizeRequests(), 2, 'the toggle-off path must notify as well');
});

test('list inserts request a composer remeasure', () => {
  const { input, click, resizeRequests } = loadComposer();
  input.value = 'one\ntwo';
  input.setSelectionRange(0, 7);

  click('ol');
  assert.equal(input.value, '1. one\n2. two');
  assert.equal(resizeRequests(), 1);
});
