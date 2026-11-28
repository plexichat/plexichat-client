// Regression: PlexiScribe's comments sidebar rebuilds every thread row from
// state on filter change / resolve / add / reply. The Reply trigger used to be
// painted with a hardcoded aria-expanded="false" and a hidden composer, so a
// composer the user had left open reverted to collapsed on the next re-render
// even though the tracked open-thread state still said open. Plain stubs only:
// scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setReplyExpanded } from '../../src/js/plexiscribe/comment-reply-disclosure.js';

// --- minimal plain-stub DOM -------------------------------------------------
function makeEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = new Map();
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    value: '',
    type: '',
    tabIndex: 0,
    style: {},
    dataset: {},
    children,
    parentNode: null,
    isConnected: true,
    attrs,
    setAttribute(name, value) {
      attrs[name] = String(value);
      if (name === 'id') el.id = String(value);
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        el.dataset[key] = String(value);
      }
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    removeAttribute(name) { delete attrs[name]; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    dispatch(name, event = {}) {
      for (const fn of listeners.get(name) || []) fn(event);
    },
    appendChild(child) { child.parentNode = el; children.push(child); return child; },
    append(...nodes) { nodes.forEach((node) => el.appendChild(node)); },
    insertBefore(node, ref) {
      const index = ref ? children.indexOf(ref) : -1;
      children.splice(index < 0 ? 0 : index, 0, node);
      node.parentNode = el;
      return node;
    },
    remove() {
      if (!el.parentNode) return;
      const index = el.parentNode.children.indexOf(el);
      if (index >= 0) el.parentNode.children.splice(index, 1);
      el.parentNode = null;
    },
    contains(node) {
      if (node === el) return true;
      return children.some((child) => child.contains(node));
    },
    closest(selector) {
      for (let node = el; node; node = node.parentNode) {
        if (selector === '[data-comment-id]' && node.dataset?.commentId != null) return node;
      }
      return null;
    },
    focus() { stubDocument.activeElement = el; },
    get childNodes() { return children; },
    querySelectorAll(selector) {
      const found = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (selector === '[data-comment-id]' && child.dataset?.commentId != null) found.push(child);
          walk(child);
        }
      };
      walk(el);
      return found;
    },
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
  };
  return el;
}

function walkAll(root, visit) {
  for (const child of root.children) {
    visit(child);
    walkAll(child, visit);
  }
}

const stubDocument = {
  body: makeEl('body'),
  activeElement: null,
  createElement(tag) { return makeEl(tag); },
  getElementById(id) {
    let found = null;
    walkAll(stubDocument.body, (node) => { if (node.id === id) found = node; });
    return found;
  },
};
stubDocument.activeElement = stubDocument.body;
globalThis.document = stubDocument;
globalThis.window = { addEventListener() {}, removeEventListener() {} };

const { createAnnotations } = await import('../../src/js/plexiscribe/annotations.js');

function thread(id) {
  return {
    id,
    block_id: 'b1',
    author_id: 'u1',
    author_name: 'Tester',
    created_at: 1,
    body: `Thought ${id}`,
    resolved: false,
    replies: [],
  };
}

function rowFor(id) {
  let row = null;
  walkAll(stubDocument.body, (node) => { if (node.dataset?.commentId === id) row = node; });
  return row;
}

function triggerFor(id) {
  const row = rowFor(id);
  let btn = null;
  walkAll(row || makeEl(), (node) => {
    if (node.className.includes('plexiscribe-comment-reply-btn')) btn = node;
  });
  return btn;
}

function composerFor(id) {
  const row = rowFor(id);
  let composer = null;
  walkAll(row || makeEl(), (node) => {
    if (node.className.includes('plexiscribe-comment-composer')) composer = node;
  });
  return composer;
}

function setup() {
  stubDocument.body.children.length = 0;
  const state = {
    comments: [thread('c1'), thread('c2')],
    readOnly: false,
    editor: null,
    headerText: '',
    footerText: '',
    trackRecords: [],
    dirty: false,
    openReplyId: 'c2',
  };
  const api = createAnnotations({
    MODAL_ID: 'ps-comments',
    state,
    $: (id) => stubDocument.getElementById(id),
    currentUserId: () => 'u1',
    currentUserName: () => 'Tester',
    persistSnapshot() {},
    formatTimestamp: (ts) => String(ts),
  });
  return { api, state };
}

test('setReplyExpanded paints one state value onto trigger and region', () => {
  const button = makeEl('button');
  const composer = makeEl('div');
  composer.classList.add('hidden');
  assert.equal(setReplyExpanded(button, composer, true, 'ps-reply-c2'), 'true');
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(button.getAttribute('aria-controls'), 'ps-reply-c2');
  assert.equal(composer.classList.contains('hidden'), false);
  assert.equal(setReplyExpanded(button, composer, false, 'ps-reply-c2'), 'false');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(composer.classList.contains('hidden'), true);
  assert.equal(setReplyExpanded(null, null, true), 'true');
});

test('a list re-render keeps an open reply disclosure expanded', () => {
  const { api, state } = setup();
  api.renderComments();
  let c2Btn = triggerFor('c2');
  assert.ok(c2Btn, 'reply trigger rendered');
  assert.equal(c2Btn.getAttribute('aria-expanded'), 'true', 'tracked open thread is expanded');
  assert.equal(composerFor('c2').classList.contains('hidden'), false, 'composer visible');
  assert.equal(triggerFor('c1').getAttribute('aria-expanded'), 'false', 'other thread collapsed');
  assert.equal(c2Btn.getAttribute('aria-controls'), composerFor('c2').id, 'controls its composer');

  // Any of the full-list re-render paths (filter change, resolve, add, reply)
  // must repaint from state, not from the collapsed markup baseline.
  api.renderComments();
  c2Btn = triggerFor('c2');
  assert.equal(c2Btn.getAttribute('aria-expanded'), 'true', 'still open after re-render');
  assert.equal(composerFor('c2').classList.contains('hidden'), false, 'still visible');

  // Toggling the trigger updates the tracked state and both paint paths.
  c2Btn.dispatch('click', { target: c2Btn });
  assert.equal(state.openReplyId, null, 'toggle-off clears tracked state');
  assert.equal(triggerFor('c2').getAttribute('aria-expanded'), 'false');
  assert.equal(composerFor('c2').classList.contains('hidden'), true);
  api.renderComments();
  assert.equal(triggerFor('c2').getAttribute('aria-expanded'), 'false', 'closed survives re-render');
});
