// Regression: the composer textarea stays editable while a send is in
// flight. The success paths cleared it unconditionally after the await, so
// text typed for the next message -- or a draft restored by switching
// channels -- was silently discarded even though it was never sent. A
// successful send must clear only the text it actually carried.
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

  const calls = { sends: 0, sent: [], saved: [], cleared: [] };
  let resolveSend = () => {};
  const pendingSend = new Promise((resolve) => { resolveSend = resolve; });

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

  win.sendMessage = async (content) => {
    calls.sends += 1;
    calls.sent.push(content);
    return pendingSend;
  };

  return {
    win, document, input, AppState, calls,
    resolveSend: (value) => resolveSend(value),
    submit: () => form.listeners.submit[0]({ preventDefault() {} }),
    type(text) {
      input.value = text;
      for (const fn of input.listeners.input || []) fn({ target: input });
    },
  };
}

test('text typed while a send is in flight survives the success clear', async () => {
  const h = makeHarness();
  h.input.value = 'hello';

  const inFlight = h.submit();
  assert.equal(h.calls.sends, 1, 'the message starts sending');

  // The textarea is not disabled during the round trip: the user starts the
  // next message (and its draft is persisted by the input listener).
  h.type('next message');
  assert.deepEqual(h.calls.saved.at(-1), ['c1', 'next message'], 'setup: the newer text is persisted');

  h.resolveSend({ id: 'm1' });
  await inFlight;

  assert.equal(h.input.value, 'next message', 'the unsent newer text is not wiped');
  assert.deepEqual(h.calls.cleared, [], 'the newer draft is not cleared either');
});

test('a draft restored by a channel switch survives the in-flight send', async () => {
  const h = makeHarness();
  h.input.value = 'hello';

  const inFlight = h.submit();

  // selectChannel swaps the shared textarea while the send is still pending.
  h.AppState.currentChannel = { id: 'c2', channel_type: 'text' };
  h.input.value = 'draft for c2';

  h.resolveSend({ id: 'm1' });
  await inFlight;

  assert.equal(h.input.value, 'draft for c2', 'the incoming channel draft is not wiped');
  assert.deepEqual(h.calls.cleared, ['c1'], 'only the channel that sent is cleared');
});

test('a normal send still clears the composer and its draft', async () => {
  const h = makeHarness();
  h.input.value = 'hello';

  const inFlight = h.submit();
  h.resolveSend({ id: 'm1' });
  await inFlight;

  assert.equal(h.input.value, '', 'the sent text is cleared');
  assert.deepEqual(h.calls.cleared, ['c1'], 'the sent channel draft is cleared');
});
