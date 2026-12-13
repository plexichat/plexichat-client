// Regression: a file pasted into the composer while a send/upload was in
// flight was silently discarded. The submit handler snapshots
// `pendingAttachments` into its upload list, the paste handler pushes the
// new file onto the same array during the await, and the success path then
// cleared the whole queue (`pendingAttachments = [])` — wiping the freshly
// previewed paste even though it was never sent. Success must drop only
// the files the send actually carried and keep later pastes queued (with
// their previews) for the next message. Plain DOM stubs, scalar only.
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
    pendingAttachments: [{ name: 'a.txt', size: 3, type: 'text/plain' }],
  };

  const calls = { uploads: 0, sends: 0, sentAttachments: [], renders: 0, clears: 0 };
  let uploadReleased = false;
  let releaseUploadFn = () => {};
  const uploadGate = new Promise((resolve) => {
    releaseUploadFn = () => { uploadReleased = true; resolve(); };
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
        if (!uploadReleased) await uploadGate;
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
    pasteFile: (file) => {
      let prevented = false;
      input.listeners.paste[0]({
        clipboardData: { items: [{ kind: 'file', getAsFile: () => file }] },
        preventDefault() { prevented = true; },
      });
      return prevented;
    },
  };
}

test('a paste queued during an in-flight upload survives that send', async () => {
  const h = makeHarness();
  const pasted = { name: 'pasted.txt', size: 5, type: 'text/plain' };

  // Start the send; its upload stays in flight behind the gate.
  const inFlight = h.submit();
  assert.equal(h.calls.uploads, 1, 'the original file starts uploading');

  // Paste a second file into the composer while the upload is in flight.
  const prevented = h.pasteFile(pasted);
  assert.equal(prevented, true, 'native paste is suppressed for a queued file');
  assert.equal(h.AppState.pendingAttachments.length, 2, 'paste queues behind the uploading file');
  assert.equal(
    h.AppState.pendingAttachments.map((f) => f.name).join(','),
    'a.txt,pasted.txt',
    'both files are queued mid-flight',
  );

  h.releaseUpload();
  await inFlight;

  assert.equal(h.calls.sends, 1, 'the in-flight send completes');
  assert.equal(
    h.calls.sentAttachments[0].map((a) => a.filename).join(','),
    'a.txt',
    'the completed message carries only the file it uploaded',
  );
  assert.equal(h.AppState.pendingAttachments.length, 1, 'the mid-flight paste is not discarded');
  assert.equal(h.AppState.pendingAttachments[0], pasted, 'the surviving queued file is the paste');
  assert.equal(h.calls.clears, 0, 'previews are not cleared while a file remains queued');
  assert.equal(h.calls.renders, 2, 'previews re-render on paste and again after the send');

  // The preserved paste can be sent by the next message, exactly once.
  h.input.value = 'second';
  await h.submit();
  assert.equal(h.calls.uploads, 2, 'the preserved paste uploads once');
  assert.equal(
    h.calls.sentAttachments[1].map((a) => a.filename).join(','),
    'pasted.txt',
    'the next message carries the preserved paste',
  );
  assert.equal(h.AppState.pendingAttachments.length, 0, 'queue empties once the paste is sent');
  assert.equal(h.calls.clears, 1, 'previews clear once the queue is empty');
});
