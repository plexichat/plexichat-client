// Regression: the settings nav column is its own scroll container
// (`.settings-sidebar { overflow-y: auto }` in layout/sidebar.css), but
// activating a section only toggled classes. On a short viewport the last
// nav rows sit below the sidebar's fold; a deep link (`#plexistash`) or a
// restored saved tab marked one of them active while the column stayed at
// scrollTop 0, so the active row was invisible until the user scrolled by
// hand. Activation must ask the browser to reveal the active row.
//
// Minimal browser stubs only; scalar/attribute assertions (no happy-dom deep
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

const sections = ['account', 'plexistash'].map((name) => ({
  id: `${name}-section`,
  classList: classList(name === 'account' ? ['active'] : []),
  setAttribute() {},
  removeAttribute() {},
}));
const byId = new Map(sections.map((section) => [section.id, section]));

const linkHandlers = new Map();
const scrollCalls = [];
const navLinks = ['account', 'plexistash'].map((name) => ({
  dataset: { section: name },
  classList: classList(name === 'account' ? ['active'] : []),
  setAttribute() {},
  removeAttribute() {},
  tabIndex: 0,
  addEventListener(type, fn) {
    if (type === 'click') linkHandlers.set(name, fn);
  },
  focus() {},
  scrollIntoView(options) {
    scrollCalls.push({ section: name, options });
  },
}));

const main = { scrollTop: 0 };
const sidebar = {};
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
    if (selector === '.settings-sidebar') return sidebar;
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

test('activating an off-fold settings tab reveals its sidebar row', () => {
  setupNavigation();

  // The initial account activation already ran; watch the deep-link case.
  scrollCalls.length = 0;

  linkHandlers.get('plexistash')({
    preventDefault() {},
    stopPropagation() {},
  });

  assert.equal(
    byId.get('plexistash-section').classList.contains('active'),
    true,
    'the clicked tab panel is shown',
  );
  assert.equal(scrollCalls.length, 1, 'exactly the activated row is revealed');
  assert.equal(scrollCalls[0].section, 'plexistash', 'the active row is the one revealed');
  assert.equal(scrollCalls[0].options.block, 'nearest',
    'nearest keeps an already-visible row from moving the column');
  assert.equal(scrollCalls[0].options.inline, 'nearest',
    'no horizontal jump is requested');
  assert.equal(scrollCalls[0].options.behavior, undefined,
    'the reveal is instant, not a smooth scroll');
});
