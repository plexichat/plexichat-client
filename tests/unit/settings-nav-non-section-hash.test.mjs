// Regression: not every hash on the settings page names a settings pane. The
// skip link targets #settings-main, so following it fires hashchange with a
// hash that matches no nav tab. The nav handler treated ANY hash as a section
// request: it snapped the visible pane back to the first tab, discarding the
// user's place, and a reload on #settings-main overwrote the persisted pane
// with the first tab. A non-section in-page anchor must leave the current
// pane (and the saved pane) alone.
//
// Minimal browser stubs only; scalar/boolean assertions.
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

const names = ['account', 'profile'];
const sections = names.map((name) => ({
  id: `${name}-section`,
  classList: classList(name === 'account' ? ['active'] : []),
  setAttribute() {},
  removeAttribute() {},
  isActive() { return this.classList.contains('active'); },
}));
const byId = new Map(sections.map((section) => [section.id, section]));
// The skip link's target is a real element, just not a settings pane.
byId.set('settings-main', { id: 'settings-main' });

const navLinks = names.map((name) => {
  const handlers = new Map();
  return {
    dataset: { section: name },
    classList: classList(name === 'account' ? ['active'] : []),
    removeAttribute() {},
    tabIndex: name === 'account' ? 0 : -1,
    focus() {},
    addEventListener(type, fn) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(fn);
    },
    click() {
      const event = { target: this, preventDefault() {}, stopPropagation() {} };
      [...(handlers.get('click') || [])].forEach((fn) => fn(event));
    },
    isActive() { return this.classList.contains('active'); },
    getAttribute(name) {
      if (name === 'aria-selected') return this._ariaSelected;
      return null;
    },
    setAttribute(name, value) {
      if (name === 'aria-selected') this._ariaSelected = value;
    },
  };
});

const location = { hash: '', pathname: '/settings', search: '' };
const history = {
  state: null,
  pushState(state, _title, url) {
    const at = String(url).indexOf('#');
    location.hash = at === -1 ? '' : String(url).slice(at);
    this.state = state;
  },
  replaceState(state) {
    this.state = state;
  },
};

const windowHandlers = { popstate: [], hashchange: [] };
const AppState = { currentUser: { id: 'user-A' } };
globalThis.AppState = AppState;

function installWindow() {
  globalThis.window = {
    AppState,
    location,
    history,
    addEventListener(type, fn) { (windowHandlers[type] ||= []).push(fn); },
    removeEventListener() {},
  };
}
installWindow();

globalThis.document = {
  body: { classList: { contains: () => false } },
  querySelector(selector) {
    if (selector === '.settings-nav') {
      return { hasAttribute: () => true, setAttribute() {} };
    }
    if (selector === '.settings-main') return { scrollTop: 0 };
    if (selector === '.settings-nav a[data-section]') return navLinks[0];
    if (selector === '.settings-nav a[data-section].active') {
      return navLinks.find((link) => link.classList.contains('active')) || null;
    }
    return null;
  },
  querySelectorAll(selector) {
    if (selector === '.settings-section') return sections;
    if (selector === '.settings-nav a[data-section]') return navLinks;
    if (selector === '.settings-nav .nav-section') return [];
    return [];
  },
  getElementById(id) { return byId.get(id) || null; },
  addEventListener() {},
  hidden: false,
};

const { setupNavigation } = await import('../../src/js/settings/navigation.js');
const persistence = await import('../../src/js/settings/navigation-state.js');

function resetDom() {
  store.clear();
  sections.forEach((section, i) => {
    section.classList.toggle('active', i === 0);
  });
  navLinks.forEach((link, i) => {
    link.classList.toggle('active', i === 0);
    link.tabIndex = i === 0 ? 0 : -1;
    link._ariaSelected = i === 0 ? 'true' : 'false';
  });
  location.hash = '';
  history.state = null;
}

function activeSection() {
  return sections.find((section) => section.isActive())?.id || '';
}

function fireHashChange() {
  [...windowHandlers.hashchange].forEach((fn) => fn({}));
}

test('following the skip link does not reset the visible settings pane', () => {
  resetDom();
  setupNavigation();
  assert.equal(activeSection(), 'account-section');

  navLinks[1].click(); // Profile
  assert.equal(activeSection(), 'profile-section');
  assert.equal(location.hash, '#profile');

  // Native fragment navigation to the skip-link target creates a new history
  // entry with no state, then fires hashchange.
  location.hash = '#settings-main';
  history.state = null;
  fireHashChange();

  assert.equal(
    activeSection(),
    'profile-section',
    'a non-section anchor keeps the pane the user was on',
  );
  assert.equal(
    navLinks[1].getAttribute('aria-selected'),
    'true',
    'the profile tab stays selected',
  );
  assert.equal(navLinks[1].tabIndex, 0, 'the roving Tab stop follows the pane');
});

test('reloading on the skip-link hash restores the saved pane', () => {
  resetDom();
  store.set(NAV_KEY, JSON.stringify({ owner: 'user-A', section: 'profile' }));
  location.hash = '#settings-main';

  persistence.installPersistentNavigation(setupNavigation);

  assert.equal(
    activeSection(),
    'profile-section',
    'the saved pane is restored even when the URL hash is not a section',
  );
  assert.equal(
    JSON.parse(store.get(NAV_KEY) || 'null')?.section,
    'profile',
    'a non-section hash does not overwrite the saved pane',
  );
});
