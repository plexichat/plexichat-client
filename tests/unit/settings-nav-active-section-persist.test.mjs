// Regression: every in-app "Settings" link points at plain `/settings` with no
// hash, so the sidebar fell back to the first section and the tab the user was
// working in was lost on each visit. The active section must be persisted in a
// bounded, owner-scoped slot, restored on a hash-less entry, and reset on an
// account switch so user B never inherits user A's tab.
//
// Minimal browser stubs only. No happy-dom DOM deep-diff assertions (they OOM).
// The persistence module is optional at import time so this file fails on the
// missing BEHAVIOUR (not on a missing module) when run against the broken tree.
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
  const handlers = [];
  return {
    dataset: { section: name },
    classList: classList(name === 'account' ? ['active'] : []),
    setAttribute() {},
    removeAttribute() {},
    closest(selector) { return selector === '.settings-nav a[data-section]' ? this : null; },
    addEventListener(type, fn) { if (type === 'click') handlers.push(fn); },
    // Real anchor click (bubbles): capture listeners run first, then this link's
    // own handler. navigation.js stops propagation only after our capture saw it.
    click() {
      const event = { target: this, preventDefault() {}, stopPropagation() {} };
      captureHandlers.forEach((fn) => fn(event));
      handlers.forEach((fn) => fn(event));
    },
    // Synthetic click used only by the restore path: no document capture phase,
    // so restoring a saved tab cannot overwrite it with the default tab.
    dispatch() { handlers.forEach((fn) => fn({ preventDefault() {}, stopPropagation() {} })); },
    isActive() { return this.classList.contains('active'); },
  };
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
  body: { classList: { contains: () => false } },
  querySelector(selector) {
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
let persistence;
try {
  persistence = await import('../../src/js/settings/navigation-state.js');
} catch {
  persistence = {};
}
const setup = typeof persistence.installPersistentNavigation === 'function'
  ? () => persistence.installPersistentNavigation(setupNavigation)
  : setupNavigation;

function resetActives() {
  sections.forEach((section) => {
    section.classList.toggle('active', section.id === 'account-section');
  });
  navLinks.forEach((link) => {
    link.classList.toggle('active', link.dataset.section === 'account');
  });
  location.hash = '';
}

function activeSectionId() {
  return sections.find((section) => section.isActive())?.id || '';
}

test('a hash-less settings visit restores the section saved on the previous visit', () => {
  store.clear();
  resetActives();
  store.set(NAV_KEY, JSON.stringify({ owner: 'user-A', section: 'profile' }));

  setup();

  assert.equal(location.hash, '', 'plain /settings has no hash to restore from');
  assert.equal(activeSectionId(), 'profile-section');
  assert.equal(navLinks[1].isActive(), true);
});

test('clicking a sidebar section persists it for the signed-in account', () => {
  store.clear();
  resetActives();

  setup();
  navLinks[1].click(); // profile

  const raw = store.get(NAV_KEY);
  assert.equal(typeof raw, 'string', 'the active section must be persisted');
  const saved = JSON.parse(raw);
  assert.equal(saved.section, 'profile');
  assert.equal(saved.owner, 'user-A');
  assert.equal(activeSectionId(), 'profile-section');
});

test('a section saved by a different owner is ignored even before the seam observes the switch', () => {
  store.clear();
  resetActives();
  // Corrupt/foreign-owner payloads must not be able to steer the sidebar.
  store.set(NAV_KEY, JSON.stringify({ owner: 'user-Z', section: 'security' }));
  AppState.currentUser = { id: 'user-A' };

  setup();

  assert.equal(activeSectionId(), 'account-section');
  assert.equal(store.has(NAV_KEY), false, 'foreign-owner state must be discarded');
});

test('an account switch clears the saved section before the next user loads settings', () => {
  store.clear();
  resetActives();
  store.set(NAV_KEY, JSON.stringify({ owner: 'user-A', section: 'profile' }));
  setup();
  assert.equal(activeSectionId(), 'profile-section');
  assert.equal(typeof globalThis.window.syncSettingsNavOwner, 'function');

  // In-tab switch: identity changes while this tab's modules stay loaded.
  AppState.currentUser = { id: 'user-B' };
  resetActives();
  setup(); // read on entry observes the new owner and resets the slot

  assert.equal(store.has(NAV_KEY), false, 'user A section must be cleared on switch');
  assert.equal(activeSectionId(), 'account-section', 'user B must not inherit user A tab');

  // The seam also clears eagerly when the canonical reconcile calls it.
  store.set(NAV_KEY, JSON.stringify({ owner: 'user-B', section: 'security' }));
  AppState.currentUser = { id: 'user-C' };
  globalThis.window.syncSettingsNavOwner();
  assert.equal(store.has(NAV_KEY), false, 'owner seam must reset persisted state');
});
