// Regression: settings tabs use automatic activation -- Arrow/Home/End keys
// switch the visible panel (ARIA tabs pattern in navigation.js). But the
// keyboard path called activateSection() directly, bypassing the click
// handler that (a) pushStates the `#section` hash and (b) is the only event
// the persistence wrapper in navigation-state.js listens for. So a section
// chosen by keyboard was lost twice over: the URL still named the previous
// section (copy/reload/Back opened the wrong tab), and closing/reopening
// settings on the hash-less `/settings` URL restored the stale
// click-persisted section instead of the one the keyboard user ended on.
//
// Minimal browser stubs only; scalar assertions (no happy-dom deep-diff).
// Mirrors the stubbing of settings-nav-active-section-persist.test.mjs:
// a link's click() runs the document capture handlers first, then the
// link's own handlers, exactly like a real bubbling anchor click.
import test from 'node:test';
import assert from 'node:assert/strict';

const NAV_KEY = 'plexichat-settings-nav-state';
const store = new Map();
globalThis.localStorage = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); },
  key(i) { return [...store.keys()][i] ?? null; },
  get length() { return store.size; },
};

function classList(initial) {
  const classes = new Set(initial);
  return {
    add: (c) => classes.add(c),
    remove: (c) => classes.delete(c),
    toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
    contains: (c) => classes.has(c),
  };
}

const captureHandlers = [];
const sections = ['account', 'profile', 'security'].map((name) => ({
  id: `${name}-section`,
  classList: classList(name === 'account' ? ['active'] : []),
  setAttribute() {},
  removeAttribute() {},
  isActive() { return this.classList.contains('active'); },
}));
const byId = new Map(sections.map((section) => [section.id, section]));

const navLinks = ['account', 'profile', 'security'].map((name) => {
  const handlers = { click: [], keydown: [] };
  const link = {
    dataset: { section: name },
    classList: classList(name === 'account' ? ['active'] : []),
    setAttribute() {},
    removeAttribute() {},
    tabIndex: name === 'account' ? 0 : -1,
    closest(selector) { return selector === '.settings-nav a[data-section]' ? this : null; },
    addEventListener(type, fn) { if (handlers[type]) handlers[type].push(fn); },
    focus() { globalThis.document.activeElement = this; },
    click() {
      const event = { target: this, preventDefault() {}, stopPropagation() {} };
      captureHandlers.forEach((fn) => fn(event));
      handlers.click.forEach((fn) => fn(event));
    },
    pressKey(key) {
      const event = { key, target: this, preventDefault() {}, stopPropagation() {} };
      handlers.keydown.forEach((fn) => fn(event));
    },
    isActive() { return this.classList.contains('active'); },
  };
  return link;
});

const location = { hash: '', pathname: '/settings', search: '' };
const AppState = { currentUser: { id: 'user-A' } };
globalThis.AppState = AppState;
globalThis.window = {
  AppState,
  location,
  history: {
    pushState(_state, _title, url) {
      const at = String(url).indexOf('#');
      location.hash = at === -1 ? '' : String(url).slice(at);
    },
    replaceState() {},
  },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.document = {
  activeElement: null,
  body: { classList: { contains: () => false } },
  querySelector(selector) {
    if (selector === '.settings-nav') return { hasAttribute: () => true, setAttribute() {} };
    if (selector === '.settings-nav a[data-section]') return navLinks[0];
    if (selector === '.settings-nav a[data-section].active') {
      return navLinks.find((link) => link.classList.contains('active')) || null;
    }
    return null;
  },
  querySelectorAll(selector) {
    if (selector === '.settings-section') return sections;
    if (selector === '.settings-nav a[data-section]') return navLinks;
    return [];
  },
  getElementById(id) { return byId.get(id) || null; },
  addEventListener(type, fn, options) {
    if (type === 'click' && options === true) captureHandlers.push(fn);
  },
  hidden: false,
};
const { setupNavigation } = await import('../../src/js/settings/navigation.js');
const persistence = await import('../../src/js/settings/navigation-state.js');
const setup = () => persistence.installPersistentNavigation(setupNavigation);

function reset() {
  store.clear();
  sections.forEach((section) => {
    section.classList.toggle('active', section.id === 'account-section');
  });
  navLinks.forEach((link) => {
    link.classList.toggle('active', link.dataset.section === 'account');
    link.tabIndex = link.dataset.section === 'account' ? 0 : -1;
  });
  location.hash = '';
  globalThis.document.activeElement = navLinks[0];
}

test('arrow-key tab activation updates the hash and persists the section like a click', () => {
  reset();
  setup();
  assert.equal(store.has(NAV_KEY), false, 'no saved section before any navigation');

  navLinks[0].focus(); // account tab has focus
  navLinks[0].pressKey('ArrowDown'); // roving-tab activation -> profile

  assert.equal(sections[1].isActive(), true, 'profile panel is shown');
  assert.equal(globalThis.document.activeElement, navLinks[1], 'focus followed the activation');
  assert.equal(location.hash, '#profile', 'URL hash names the keyboard-chosen section');

  const raw = store.get(NAV_KEY);
  assert.equal(typeof raw, 'string', 'keyboard activation persisted a section');
  const saved = JSON.parse(raw);
  assert.equal(saved.section, 'profile', 'persisted slot holds the keyboard-chosen section');
  assert.equal(saved.owner, 'user-A');
});

test('End-key tab activation persists the last section too', () => {
  reset();
  setup();

  navLinks[0].focus();
  navLinks[0].pressKey('End'); // -> security

  assert.equal(sections[2].isActive(), true, 'security panel is shown');
  assert.equal(location.hash, '#security', 'URL hash names the End-chosen section');
  const saved = JSON.parse(store.get(NAV_KEY) || 'null');
  assert.equal(saved?.section, 'security', 'persisted slot holds the End-chosen section');
});
