// Regression: the composer's inline "Uploading N file(s)..." progress indicator
// was a purely visual state - no role / aria-live / aria-atomic - so assistive
// tech never announced upload progress. This drives the real submit handler
// with plain DOM stubs (no happy-dom) and asserts only scalar / attribute
// state: the indicator exposes role=status / aria-live=polite /
// aria-atomic=true while in flight, is removed on a rejected batch (no
// permanent progress), errors are surfaced as error toasts, and the draft +
// queue survive for retry.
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
const settle = async () => {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
};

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

function makeHarness({ uploadImpl, sendImpl }) {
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

  const calls = { uploads: 0, sends: 0, toasts: [] };
  const win = {
    document,
    showToast: (message, type) => { calls.toasts.push([String(message), type]); },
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
    { uploadAttachment: async (...a) => { calls.uploads += 1; return uploadImpl(...a); } },
    quiet,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop, noop, noop, noop, noop, noop, noop, noop, noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState, mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  ).setupComposerListeners();

  win.sendMessage = async (...a) => { calls.sends += 1; return sendImpl(...a); };
  input.value = 'hello';
  return { win, document, input, AppState, calls, submit: () => form.listeners.submit[0] };
}

test('composer upload progress is announced to assistive tech', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = makeHarness({
    uploadImpl: async () => ({ id: 'f1', url: '/f1', content_type: 'text/plain', size: 3, hash: 'h' }),
    sendImpl: () => gate,
  });

  const done = h.submit()({ preventDefault() {} });
  await settle();

  const status = h.document.getElementById('attachment-upload-status');
  assert.notEqual(status, null, 'progress indicator is mounted while the send is pending');
  assert.equal(status.getAttribute('role'), 'status', 'progress is a live status region');
  assert.equal(status.getAttribute('aria-live'), 'polite', 'progress is announced politely');
  assert.equal(status.getAttribute('aria-atomic'), 'true', 'the whole message is re-announced');
  assert.match(status.innerHTML, /Uploading 2 file\(s\)/, 'the label carries progress state');
  assert.equal(h.input.getAttribute('aria-busy'), 'true', 'composer advertises busy');

  release({ id: 'm1' });
  await done;
  assert.equal(h.document.getElementById('attachment-upload-status'), null,
    'indicator is removed after the send completes');
});

test('a rejected upload batch clears progress, surfaces an error toast, and keeps retry state', async () => {
  const h = makeHarness({
    uploadImpl: async () => ({ error: { message: 'denied by policy' } }),
    sendImpl: async () => ({ id: 'm1' }),
  });

  await h.submit()({ preventDefault() {} });

  assert.equal(h.document.getElementById('attachment-upload-status'), null,
    'no permanent progress indicator after every upload is rejected');
  assert.equal(h.calls.uploads, 2, 'both uploads were attempted');
  assert.equal(h.calls.sends, 0, 'nothing is sent when all uploads fail');
  assert.equal(h.calls.toasts.length, 2, 'each rejected file surfaces an error');
  assert.deepEqual(h.calls.toasts.map((t) => t[1]), ['error', 'error'],
    'errors use the error type the toast center announces assertively');
  assert.equal(h.input.value, 'hello', 'draft is kept for retry');
  assert.equal(h.AppState.pendingAttachments.length, 2, 'attachment queue is kept for retry');
});
