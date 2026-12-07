// Reduced-motion regression pins for the remaining JS smooth-scroll call sites.
// Each site used to pass behavior: 'smooth' unconditionally. A CSS
// @media (prefers-reduced-motion: reduce) rule cannot override the JS scroll
// behavior option, so reduced-motion users still got an animated scroll.
// These pins guard both the matchMedia helper and the 'auto' fallback at the
// call site, so a checkpoint commit that lands a test but reverts its source
// cannot slip through.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const SITES = [
  {
    name: 'server-settings create-automod-rule jump',
    file: '../../src/js/modules/servers/parts/server-settings-ui.js',
    scroll: ".scrollIntoView({ behavior });",
  },
  {
    name: 'mobile keyboard input jump',
    file: '../../src/js/mobile.js',
    scroll: ".scrollIntoView({ block: 'end', behavior });",
  },
  {
    name: 'artifact inline-message jump',
    file: '../../src/js/artifacts.js',
    scroll: '.scrollIntoView({ behavior, block: "center" });',
  },
];

for (const site of SITES) {
  test(`${site.name}: committed source guards the jump`, () => {
    const src = read(site.file);
    assert.match(
      src,
      /window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)/,
      'the matchMedia guard must be present in the source',
    );
    assert.match(
      src,
      /prefersReducedMotion\(\) \? 'auto' : 'smooth'/,
      "the call site must fall back to 'auto' for reduced-motion users",
    );
    assert.ok(
      src.includes(site.scroll),
      `the scroll call must use the computed behavior: ${site.scroll}`,
    );
    assert.doesNotMatch(
      src,
      /scrollIntoView\(\{[^}]*behavior: ['"]smooth['"]/,
      'no unconditional smooth scroll may remain in the file',
    );
  });
}

// Behavioral pin for the mobile keyboard jump: exercise the deferred
// scroll callback with both motion preferences.
let reduceMotion = false;
globalThis.window = {
  matchMedia(query) {
    assert.equal(query, '(prefers-reduced-motion: reduce)');
    return { matches: reduceMotion };
  },
  addEventListener() {},
};
globalThis.document = {
  addEventListener() {},
};

await import('../../src/js/mobile.js');

function keyboardScroll() {
  const scrolls = [];
  const input = { style: {}, scrollIntoView(o) { scrolls.push(o); } };
  const messages = { scrollTop: 0, scrollHeight: 100 };
  globalThis.document = {
    addEventListener() {},
    querySelector(sel) {
      if (sel === '.app-container') return { style: {} };
      if (sel === '.mobile-nav') return { style: {} };
      return null;
    },
    getElementById(id) {
      if (id === 'message-input-container') return input;
      if (id === 'messages-container') return messages;
      return null;
    },
    documentElement: { style: { setProperty() {} } },
    body: { classList: { add() {} } },
  };

  const realRaf = globalThis.requestAnimationFrame;
  const realTimeout = globalThis.setTimeout;
  const deferred = [];
  globalThis.requestAnimationFrame = (fn) => fn();
  globalThis.setTimeout = (fn) => { deferred.push(fn); return 0; };
  try {
    window.MobileManager._applyKeyboardAdjustments(300);
    for (const fn of deferred) fn();
  } finally {
    globalThis.requestAnimationFrame = realRaf;
    globalThis.setTimeout = realTimeout;
  }
  assert.equal(scrolls.length, 1, 'the keyboard jump must issue one scroll');
  return scrolls[0];
}

test('mobile keyboard jump: normal-motion users keep the smooth scroll', () => {
  reduceMotion = false;
  const options = keyboardScroll();
  assert.equal(options.behavior, 'smooth');
  assert.equal(options.block, 'end');
});

test('mobile keyboard jump: reduced-motion users get an instant scroll', () => {
  reduceMotion = true;
  const options = keyboardScroll();
  assert.equal(options.behavior, 'auto');
  assert.equal(options.block, 'end');
});
