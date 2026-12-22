// Regression: the composer handled pasted files but had no drop target at
// all. Dropping a file on it fell through to the browser (navigating away and
// losing the draft) or was claimed by the suite's document-level Stash
// dropzone, which answered "Open Stash to upload dropped files" even though
// the drop landed on the message composer. A dropped file must join the
// pending queue through the same guard as paste/file-pick, a rejected file
// must be explained instead of vanishing, and a text drag must keep its
// native behaviour.
//
// The composer module is evaluated with its imports stripped (the established
// harness pattern for listeners-composer.js); queueAttachmentError is
// injected so each test can decide which dropped file the shared guard
// refuses. Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// listeners-composer.js imports the slowmode constants from
// ./slowmode-validate.js; the stripped module body resolves them as free
// identifiers. Bind the real module values where that resolution looks.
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
  const classes = new Set();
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
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, force) {
        const on = force === undefined ? !classes.has(name) : Boolean(force);
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
      contains(name) { return classes.has(name); },
    },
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
    contains() { return false; },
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
  const container = makeEl('div', 'message-input-container');
  const previewContainer = makeEl('div', 'attachment-preview-container');
  const head = makeEl('head');
  const body = makeEl('body');
  const roots = [head, body, form, input, container, previewContainer];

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
    pendingAttachments: [],
  };

  const calls = { renders: 0, toasts: [], guardCalls: [] };
  let queueGuard = () => null;
  const win = {
    document,
    showToast(message, type) { calls.toasts.push([String(message), type]); },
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
    { uploadAttachment: async () => null },
    quiet,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop, noop,
    noop,
    () => { calls.renders += 1; },
    (file) => { calls.guardCalls.push(file.name); return queueGuard(file); },
    noop, noop, noop, noop, noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState, mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  ).setupComposerListeners();

  const dispatch = (target, type, dataTransfer) => {
    let prevented = false;
    let propagationStopped = false;
    const event = {
      type,
      dataTransfer,
      relatedTarget: null,
      preventDefault() { prevented = true; },
      stopPropagation() { propagationStopped = true; },
    };
    for (const listener of target.listeners[type] || []) listener(event);
    return {
      get defaultPrevented() { return prevented; },
      get propagationStopped() { return propagationStopped; },
    };
  };

  return {
    document, input, container, AppState, calls,
    setQueueGuard(fn) { queueGuard = fn; },
    drop(files, types = ['Files']) {
      return dispatch(container, 'drop', { types, files, items: files.map(() => ({ kind: 'file' })) });
    },
    dragover(types = ['Files']) {
      return dispatch(container, 'dragover', { types, files: [] });
    },
    dragOverClass() { return container.classList.contains('drag-over'); },
  };
}

const file = (name, size = 10) => ({ name, size, type: 'text/plain' });

test('dropping a file on the composer queues it instead of navigating away', () => {
  const h = makeHarness();
  const dropped = file('notes.txt');
  const result = h.drop([dropped]);

  assert.equal(result.defaultPrevented, true, 'the browser must not open the dropped file');
  assert.equal(result.propagationStopped, true, 'the document-level dropzone must not also claim it');
  assert.deepEqual(h.AppState.pendingAttachments, [dropped], 'the file joins the pending queue');
  assert.equal(h.calls.renders, 1, 'the preview is rendered for the queued file');
  assert.deepEqual(h.calls.toasts, [], 'a valid drop is not an error');
});

test('a file rejected by the shared queue guard is explained, not silently dropped', () => {
  const h = makeHarness();
  h.setQueueGuard(() => 'big.bin is too large (max 10MB)');
  const result = h.drop([file('big.bin', 20 * 1024 * 1024)]);

  assert.equal(result.defaultPrevented, true, 'the browser still must not navigate to the file');
  assert.deepEqual(h.calls.guardCalls, ['big.bin'], 'the shared guard is consulted');
  assert.deepEqual(h.AppState.pendingAttachments, [], 'a refused file is not queued');
  assert.equal(h.calls.renders, 0, 'nothing new is previewed');
  assert.deepEqual(h.calls.toasts, [['big.bin is too large (max 10MB)', 'error']],
    'the size limit is surfaced as an error toast');
});

test('one rejected file does not discard the valid files in the same drop', () => {
  const h = makeHarness();
  h.setQueueGuard((f) => (f.name === 'big.bin' ? 'big.bin is too large (max 10MB)' : null));
  const ok = file('ok.txt');
  h.drop([file('big.bin', 20 * 1024 * 1024), ok]);

  assert.deepEqual(h.AppState.pendingAttachments, [ok], 'the valid file is still queued');
  assert.equal(h.calls.renders, 1, 'the surviving file is previewed');
  assert.equal(h.calls.toasts.length, 1, 'the rejected file is reported once');
});

test('a text drag keeps its native drop behaviour', () => {
  const h = makeHarness();
  const result = h.drop([], ['text/plain']);

  assert.equal(result.defaultPrevented, false, 'dropping text into the textarea is left alone');
  assert.deepEqual(h.AppState.pendingAttachments, [], 'no attachment is invented from text');
  assert.equal(h.calls.renders, 0);
});

test('dragover over the composer marks it as a file target', () => {
  const h = makeHarness();
  const result = h.dragover();
  assert.equal(result.defaultPrevented, true, 'dragover must accept the file drop');
  assert.equal(h.dragOverClass(), true, 'the composer paints the drop state');
});

test('dropping a file with no channel selected says so and queues nothing', () => {
  const h = makeHarness();
  h.AppState.currentChannel = null;
  h.drop([file('notes.txt')]);

  assert.deepEqual(h.AppState.pendingAttachments, [], 'no queue is created without a channel');
  assert.deepEqual(h.calls.toasts, [['Select a channel first', 'error']]);
});
