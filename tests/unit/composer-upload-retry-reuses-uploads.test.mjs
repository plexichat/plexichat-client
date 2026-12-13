// Regression: when a send is refused AFTER its attachments uploaded fine,
// the composer keeps the draft + queue for retry. The retry used to upload
// every file again, orphaning a fresh server-side copy of each one per
// attempt (the queue holds raw Files, so nothing remembered the first
// upload). A retry in the same channel must reuse the successful uploads;
// a retry after switching channels must not (uploads are channel-scoped).
// Plain DOM stubs, scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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
    currentUser: { id: 'me' },
    currentChannel: { id: 'c1', channel_type: 'text' },
    replyingTo: null,
    editingMessage: null,
    pendingAttachments: [{ name: 'a.txt', size: 3 }, { name: 'b.txt', size: 3 }],
  };

  const calls = { uploads: 0, sends: 0, sentAttachments: [], sendImpl: async () => null };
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
    noop, noop, noop, noop, noop, noop, noop, noop, noop, noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState, mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  ).setupComposerListeners();

  win.sendMessage = async (...a) => {
    calls.sends += 1;
    calls.sentAttachments.push(a[2] || []);
    return calls.sendImpl(...a);
  };
  input.value = 'hello';
  return {
    win, document, input, AppState, calls,
    submit: () => form.listeners.submit[0]({ preventDefault() {} }),
  };
}

test('a retry after a refused send reuses the uploads instead of duplicating them', async () => {
  const h = makeHarness();
  h.calls.sendImpl = async () => null;

  await h.submit();
  assert.equal(h.calls.uploads, 2, 'first attempt uploads both files');
  assert.equal(h.calls.sends, 1, 'first attempt tries to send');
  assert.equal(h.AppState.pendingAttachments.length, 2, 'queue is kept for retry');
  assert.equal(h.input.value, 'hello', 'draft is kept for retry');

  h.calls.sendImpl = async () => ({ id: 'm1' });
  await h.submit();

  assert.equal(h.calls.uploads, 2, 'retry does not re-upload already-uploaded files');
  assert.equal(h.calls.sends, 2, 'retry sends the message');
  assert.equal(h.calls.sentAttachments[1].length, 2, 'retry still carries both attachments');
  assert.equal(
    h.calls.sentAttachments[1].map((a) => a.filename).join(','),
    'a.txt,b.txt',
    'retry carries the same files',
  );
  assert.equal(h.AppState.pendingAttachments.length, 0, 'queue cleared after success');
  assert.equal(h.input.value, '', 'draft cleared after success');
});

test('a cached upload is not reused after switching channels', async () => {
  const h = makeHarness();
  h.calls.sendImpl = async () => null;

  await h.submit();
  assert.equal(h.calls.uploads, 2, 'first attempt uploads both files');

  h.AppState.currentChannel = { id: 'c2', channel_type: 'text' };
  h.calls.sendImpl = async () => ({ id: 'm2' });
  await h.submit();

  assert.equal(h.calls.uploads, 4, 'uploads are channel-scoped, so c2 re-uploads');
  assert.equal(h.calls.sentAttachments[1][0].metadata.file_id, 'c2-a.txt',
    'the retry carries the c2 upload, not the cached c1 one');
});
