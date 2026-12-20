// Regression: a queued attachment removed while its upload is in flight was
// still carried by the message. The submit handler snapshots
// `pendingAttachments` into its upload list before awaiting the network, and
// the preview chips stay interactive during a send, so `removeAttachment()`
// could splice the file out of the queue without the in-flight batch noticing.
// The send then posted the "cancelled" file anyway. The batch must reconcile
// with the live queue after the await and drop files the user removed.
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
    pendingAttachments: [
      { name: 'a.txt', size: 3, type: 'text/plain' },
      { name: 'b.txt', size: 3, type: 'text/plain' },
    ],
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
    // Mirror the real clearAttachmentPreviews: it empties the queue.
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
    // Mirror attachments.js removeAttachment(): splice the queue entry and
    // re-render the remaining chips.
    removeQueued: (index) => {
      AppState.pendingAttachments.splice(index, 1);
      calls.renders += 1;
    },
  };
}

test('a file removed while it uploads is not carried by the send', async () => {
  const h = makeHarness();

  const inFlight = h.submit();
  assert.equal(h.calls.uploads, 2, 'both queued files start uploading');

  // The user clicks the remove chip on a.txt while the upload is in flight.
  h.removeQueued(0);
  assert.equal(
    h.AppState.pendingAttachments.map((f) => f.name).join(','),
    'b.txt',
    'the cancelled file leaves the queue',
  );

  h.releaseUpload();
  await inFlight;

  assert.equal(h.calls.sends, 1, 'the message is still sent');
  assert.equal(
    h.calls.sentAttachments[0].map((a) => a.filename).join(','),
    'b.txt',
    'only the file still queued is attached; the cancelled upload is dropped',
  );
  assert.equal(h.AppState.pendingAttachments.length, 0, 'the sent file leaves the queue');
});

test('removing every file mid-upload sends nothing and keeps the text', async () => {
  const h = makeHarness();

  const inFlight = h.submit();
  h.removeQueued(0);
  h.removeQueued(0);
  assert.equal(h.AppState.pendingAttachments.length, 0, 'the queue is empty');

  h.releaseUpload();
  await inFlight;

  assert.equal(h.calls.sends, 0, 'an empty attachment batch does not post a message');
  assert.equal(h.input.value, 'hello', 'the text stays in the composer for the next send');
});
