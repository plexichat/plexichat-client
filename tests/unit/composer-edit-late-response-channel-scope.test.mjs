// Regression: the composer's edit-submit continuation deleted the edit marker
// from the shared textarea after the PATCH resolved, even when the user had
// switched channels (and started another edit there) in the meantime. The
// late response must only clear the marker it submitted with; the new
// channel's edit state and restored draft must survive. Plain DOM stubs,
// scalar assertions only.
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
  const head = makeEl('head');
  const body = makeEl('body');
  const roots = [head, body, form, input];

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

  const calls = { edits: [], saved: [], cleared: [] };
  let resolveEdit = () => {};
  const pendingEdit = new Promise((resolve) => { resolveEdit = resolve; });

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
    { uploadAttachment: async () => null },
    quiet,
    (fn) => { fn(); return 1; }, noop,
    (fn) => { fn(); return 1; }, noop,
    noop, noop, noop, noop, noop, noop, noop, noop, noop,
    (channelId, text) => { calls.saved.push([channelId, text]); },
    (channelId) => { calls.cleared.push(channelId); },
    noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState, mention,
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
  ).setupComposerListeners();
  win.handleMentionInput = noop;

  win.editMessage = async (messageId, content) => {
    calls.edits.push({ messageId, content });
    return pendingEdit;
  };

  return {
    win, document, input, AppState, calls,
    resolveEdit: (value) => resolveEdit(value),
    submit: () => form.listeners.submit[0]({ preventDefault() {} }),
    // selectChannel() repaints the shared textarea and may leave a fresh edit
    // open in the incoming channel.
    switchChannel(id, draft, editId = undefined) {
      AppState.currentChannel = { id, channel_type: 'text' };
      input.value = draft;
      if (editId === undefined) delete input.dataset.editId;
      else input.dataset.editId = editId;
      AppState.editingMessage = editId === undefined ? null : { id: editId };
    },
  };
}

test('a late edit success does not delete the edit marker opened in the new channel', async () => {
  const h = makeHarness();
  h.input.value = 'my edit';
  h.input.dataset.editId = 'm1';

  const inFlight = h.submit();
  assert.equal(h.calls.edits.length, 1, 'the edit PATCH starts');
  assert.equal(h.calls.edits[0].messageId, 'm1');

  h.switchChannel('c2', 'editing b', 'm2');
  h.resolveEdit({ id: 'm1', channel_id: 'c1', content: 'my edit' });
  await inFlight;

  assert.equal(h.input.dataset.editId, 'm2', "the new channel's edit target is not deleted");
  assert.equal(h.input.value, 'editing b', "the new channel's edit draft is not cleared");
  assert.equal(h.AppState.editingMessage?.id, 'm2', "the new channel's edit state survives");
  assert.deepEqual(h.calls.cleared, ['c1'], 'only the submitted channel draft is cleared');
});

test('a late edit success keeps the restored draft of the new channel', async () => {
  const h = makeHarness();
  h.input.value = 'my edit';
  h.input.dataset.editId = 'm1';

  const inFlight = h.submit();
  h.switchChannel('c2', 'draft in b');
  h.resolveEdit({ id: 'm1', channel_id: 'c1', content: 'my edit' });
  await inFlight;

  assert.equal(h.input.value, 'draft in b', "the incoming channel's draft is preserved");
  assert.equal(h.input.dataset.editId, undefined, 'no edit marker is resurrected in the new channel');
  assert.deepEqual(h.calls.cleared, ['c1'], 'only the channel that submitted is cleared');
});

test('a normal edit success still clears the composer and its marker', async () => {
  const h = makeHarness();
  h.input.value = 'my edit';
  h.input.dataset.editId = 'm1';

  const inFlight = h.submit();
  h.resolveEdit({ id: 'm1', channel_id: 'c1', content: 'my edit' });
  await inFlight;

  assert.equal(h.input.value, '', 'the saved edit buffer is cleared');
  assert.equal(h.input.dataset.editId, undefined, 'the edit marker is dropped');
  assert.deepEqual(h.calls.cleared, ['c1'], 'the submitted channel draft is cleared');
});
