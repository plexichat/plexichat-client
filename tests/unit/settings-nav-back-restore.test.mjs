// Regression: Back/Forward between settings tabs. Clicking a tab pushStates
// `#section`; going Back to the hash-less entry that opened settings left no
// section in the URL, so applyHash() snapped to the FIRST tab -- not the tab
// the entry was showing -- and the persisted slot still named the tab we just
// left. Back must reopen the section that entry displayed and keep the saved
// slot in step with it.
//
// Minimal browser stubs only; scalar assertions (no happy-dom deep-diff).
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
    tabIndex: name === 'account' ? 0 : -1,
    closest(selector) { return selector === '.settings-nav a[data-section]' ? this : null; },
    addEventListener(type, fn) { if (type === 'click') handlers.push(fn); },
    // Real anchor click: document capture listeners run first, then the
    // link's own handler.
    click() {
      const event = { target: this, preventDefault() {}, stopPropagation() {} };
      captureHandlers.forEach((fn) => fn(event));
      handlers.forEach((fn) => fn(event));
    },
    // Synthetic click used by the restore path (no capture phase).
    dispatch() { handlers.forEach((fn) => fn({ preventDefault() {}, stopPropagation() {} })); },
    isActive() { return this.classList.contains('active'); },
  };
});

const location = { hash: '', pathname: '/settings', search: '' };
const entries = [{ state: null, hash: '' }];
let entryIndex = 0;
const history = {
  state: null,
  pushState(state, _title, url) {
    const at = String(url).indexOf('#');
    location.hash = at === -1 ? '' : String(url).slice(at);
    entries.length = entryIndex + 1;
    entries.push({ state, hash: location.hash });
    entryIndex = entries.length - 1;
    history.state = state;
  },
  replaceState(state) {
    entries[entryIndex] = { state, hash: location.hash };
    history.state = state;
  },
  back() {
    if (entryIndex === 0) return false;
    entryIndex -= 1;
    const entry = entries[entryIndex];
    location.hash = entry.hash;
    history.state = entry.state;
    return true;
  },
};

const windowHandlers = { popstate: [], hashchange: [] };
const AppState = { currentUser: { id: 'user-A' } };
globalThis.AppState = AppState;
globalThis.window = {
  AppState,
  location,
  history,
  addEventListener(type, fn) { (windowHandlers[type] ||= []).push(fn); },
  removeEventListener() {},
};

globalThis.document = {
  body: { classList: { contains: () => false } },
  querySelector(selector) {
    if (selector === '.settings-nav') {
      return { hasAttribute: () => true, setAttribute() {} };
    }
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

function activeSectionId() {
  return sections.find((section) => section.isActive())?.id || '';
}

function goBack() {
  assert.equal(history.back(), true, 'test history has an entry to go back to');
  [...windowHandlers.popstate].forEach((fn) => fn({ state: history.state }));
  [...windowHandlers.hashchange].forEach((fn) => fn({}));
}

test('Back to the hash-less entry reopens the section that entry showed', () => {
  store.clear();
  store.set(NAV_KEY, JSON.stringify({ owner: 'user-A', section: 'profile' }));
  entries.length = 0;
  entries.push({ state: null, hash: '' });
  entryIndex = 0;
  history.state = null;
  location.hash = '';

  setup();
  assert.equal(activeSectionId(), 'profile-section', 'saved tab restored on entry');

  navLinks[2].click(); // security
  assert.equal(location.hash, '#security');
  assert.equal(activeSectionId(), 'security-section');

  goBack();

  assert.equal(location.hash, '', 'Back returns to the hash-less URL');
  assert.equal(
    activeSectionId(),
    'profile-section',
    'Back reopens the tab the entry was showing, not the first tab',
  );
  assert.equal(
    JSON.parse(store.get(NAV_KEY) || 'null')?.section,
    'profile',
    'the persisted slot follows Back so close/reopen agrees',
  );
  assert.equal(
    history.state?.settingsSection,
    'profile',
    'the hash-less entry stays named with the section it shows',
  );
});
