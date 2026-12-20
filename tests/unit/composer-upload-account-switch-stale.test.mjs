// Regression: a same-tab account switch during an in-flight attachment
// upload reused the composer's continuation for the wrong account.
//
//  * The submit handler snapshots `pendingAttachments`, awaits the uploads,
//    and only then starts the message send. The account can change during
//    that await; the send would then run under the new account's credentials
//    into whatever channel is current, carrying the previous account's text
//    and file.
//  * The pending attachment queue itself is not namespaced per user, so the
//    new account would also see the previous account's files in its composer
//    and could send them later.
//
// Assertions are scalar (send/upload counts, attachment names, clear count) --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { reconcileUserScopedCache } = await import(
  '../../src/js/app/lifecycle.js'
);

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

const SLASH_COMMANDS = [];
const SLASH_MODES = { HIDDEN: 'hidden', EMPTY: 'empty', RESULTS: 'results' };
const filterSlashCommands = () => [];
const getSlashPopupState = () => ({ mode: SLASH_MODES.HIDDEN, results: [] });

function makeEl(tag = 'div', id = '') {
  return {
    tagName: String(tag).toUpperCase(),
    id,
    children: [],
    attrs: Object.create(null),
    listeners: Object.create(null),
    style: {},
    dataset: {},
    value: '',
    disabled: false,
    scrollHeight: 100,
    textContent: '',
    _innerHTML: '',
    parentNode: null,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
    insertBefore(child) { this.children.unshift(child); child.parentNode = this; return child; },
    remove() {
      this._removed = true;
      if (this.parentNode) {
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
      }
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, height: 0 }; },
    focus() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this.children = []; },
  };
}

function findById(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const found = findById(child, id);
    if (found) return found;
  }
  return null;
}

function makeHarness() {
  const form = makeEl('form', 'message-form');
  const button = makeEl('button');
  form.querySelector = (sel) =>
    sel.includes('button') || sel.includes('.send-btn') ? button : null;
  const input = makeEl('textarea', 'message-input');
  const previewContainer = makeEl('div', 'attachment-preview-container');
  const head = makeEl('head');
  const body = makeEl('body');
  const roots = [head, body, form, input, previewContainer];

  const document = {
    head,
    body,
    getElementById(id) {
      for (const r of roots) {
        const f = findById(r, id);
        if (f) return f;
      }
      return null;
    },
    createElement(tag) { return makeEl(tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };

  const AppState = {
    currentServer: null,
    currentUser: { id: 'user-a' },
    currentChannel: { id: 'channel-1', channel_type: 'text' },
    replyingTo: null,
    editingMessage: null,
    pendingAttachments: [{ name: 'a.txt', size: 3, type: 'text/plain' }],
  };

  const calls = { uploads: 0, sends: 0, sentAttachments: [], renders: 0, clears: 0 };
  let releaseUploadFn = () => {};
  const uploadGate = new Promise((resolve) => {
    releaseUploadFn = () => resolve();
  });

  const win = {
    document,
    showToast() {},
    renderInlineLoading: (label) => `<span class="spinner"></span>${label}`,
    openModal() {}, closeModal() {}, addEventListener() {},
  };

  const quiet = { log() {}, warn() {}, error() {} };
  const mention = { isVisible: false, hide() {}, hasSelection() { return false; } };
  const noop = () => {};

  const run = new Function(
    'window', 'document', 'AppState', 'PlexiAPI', 'console',
    'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
    'sendTypingIndicator', 'stopTypingIndicator', 'openPollComposerGlobal',
    'clearAttachmentPreviews', 'renderAttachmentPreviews', 'queueAttachmentError',
    'wireInviteCopy', 'flagFieldError', 'clearFieldError', 'saveDraft', 'clearDraft',
    'validateSlowmode', 'SLASH_COMMANDS', 'SLASH_MODES', 'filterSlashCommands',
    'getSlashPopupState', 'MentionAutocomplete',
    'initCreateChannelAnnouncer', 'announceCreateChannelError',
    'clearCreateChannelAnnouncement', 'createCreationDraftGuard',
    composerSrc + '\nreturn { setupComposerListeners };',
  );

  run(
    win, document, AppState,
    {
      uploadAttachment: async (channelId, file) => {
        calls.uploads += 1;
        await uploadGate;
        return {
          id: `${channelId}-${file.name}`,
          url: `/${channelId}/${file.name}`,
          content_type: 'text/plain',
          size: file.size,
          hash: 'h',
        };
      },
    },
    quiet,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop, noop,
    () => { calls.clears += 1; AppState.pendingAttachments = []; },
    () => { calls.renders += 1; },
    () => null,
    noop, noop, noop, noop, noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState, mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  ).setupComposerListeners();

  win.sendMessage = async (...a) => {
    calls.sends += 1;
    calls.sentAttachments.push(a[2] || []);
    return { id: `m${calls.sends}` };
  };
  input.value = 'hello';
  return {
    win, document, input, AppState, calls,
    releaseUpload: () => releaseUploadFn(),
    submit: () => form.listeners.submit[0]({ preventDefault() {} }),
  };
}

test('an account switch during an in-flight upload drops the send continuation', async () => {
  const h = makeHarness();

  const inFlight = h.submit();
  assert.equal(h.calls.uploads, 1, 'the queued file starts uploading');

  // Same-tab switch while the upload is in flight: the composer module is
  // reused and the new account is on a different channel.
  h.AppState.currentUser = { id: 'user-b' };
  h.AppState.currentChannel = { id: 'channel-2', channel_type: 'text' };
  h.releaseUpload();
  await inFlight;

  assert.equal(
    h.calls.sends,
    0,
    'the previous account message is not sent under the new account',
  );
});

test('an unchanged account still sends the uploaded message', async () => {
  const h = makeHarness();

  const inFlight = h.submit();
  h.releaseUpload();
  await inFlight;

  assert.equal(h.calls.sends, 1, 'the message is sent once');
  assert.equal(
    h.calls.sentAttachments[0].map((a) => a.filename).join(','),
    'a.txt',
    'the uploaded file is carried by the message',
  );
});

test('an account switch clears the pending attachment queue', () => {
  let clears = 0;
  window.clearAttachmentPreviews = () => { clears += 1; };
  globalThis.AppState = { lastRead: {}, unreadCounts: {} };

  localStorage.setItem('plexichat-active-user-id', 'user-a');
  reconcileUserScopedCache('user-b');
  assert.equal(clears, 1, 'the previous account attachments are dropped');

  reconcileUserScopedCache('user-b');
  assert.equal(clears, 1, 'the same account keeps its composer queue');

  reconcileUserScopedCache('user-c');
  assert.equal(clears, 2, 'the next identity change clears again');
});
