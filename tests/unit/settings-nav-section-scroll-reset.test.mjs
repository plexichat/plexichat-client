// Regression: the settings sidebar tabs swap `.settings-section` panels inside
// `.settings-main`, which is its own scroll container (`overflow-y: auto`).
// Activating a tab only toggled the `active` class; it never reset the scroll
// offset. Navigating from a long panel (e.g. Notifications) to another long
// panel left the content scrolled to the old position, so the newly selected
// panel opened mid-way down with its heading off-screen.
//
// Minimal browser stubs only; scalar/boolean assertions (no happy-dom deep
// diff). This file fails on the missing behaviour against the broken tree.
import test from 'node:test';
import assert from 'node:assert/strict';

function classList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (c) => classes.add(c),
    remove: (c) => classes.delete(c),
    toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
    contains: (c) => classes.has(c),
  };
}

const sections = ['account', 'profile'].map((name) => ({
  id: `${name}-section`,
  classList: classList(name === 'account' ? ['active'] : []),
  setAttribute() {},
  removeAttribute() {},
}));
const byId = new Map(sections.map((section) => [section.id, section]));

const linkHandlers = new Map();
const navLinks = ['account', 'profile'].map((name) => ({
  dataset: { section: name },
  classList: classList(name === 'account' ? ['active'] : []),
  setAttribute() {},
  removeAttribute() {},
  tabIndex: 0,
  addEventListener(type, fn) {
    if (type === 'click') linkHandlers.set(name, fn);
  },
  focus() {},
}));

const main = { scrollTop: 640 };
const location = { hash: '', pathname: '/settings', search: '' };

globalThis.window = {
  location,
  history: { pushState(_s, _t, url) { location.hash = String(url).slice(String(url).indexOf('#')); } },
  addEventListener() {},
};
globalThis.document = {
  body: { classList: { contains: () => false } },
  querySelector(selector) {
    if (selector === '.settings-nav') {
      return { hasAttribute: () => true, setAttribute() {} };
    }
    if (selector === '.settings-main') return main;
    return null;
  },
  querySelectorAll(selector) {
    if (selector === '.settings-section') return sections;
    if (selector === '.settings-nav a[data-section]') return navLinks;
    if (selector === '.settings-nav .nav-section') return [];
    return [];
  },
  getElementById(id) { return byId.get(id) || null; },
};

const { setupNavigation } = await import('../../src/js/settings/navigation.js');

test('activating a settings tab scrolls the content pane back to the top', () => {
  setupNavigation();

  // Simulate the user having scrolled deep into the current panel.
  main.scrollTop = 640;

  // Clicking the Profile tab swaps panels; the content pane must start at the
  // top of the newly selected panel so its heading is visible.
  linkHandlers.get('profile')({
    preventDefault() {},
    stopPropagation() {},
  });

  assert.equal(
    byId.get('profile-section').classList.contains('active'),
    true,
    'the clicked tab panel is shown',
  );
  assert.equal(
    main.scrollTop,
    0,
    'the content pane is scrolled to the top of the newly selected panel',
  );
});
