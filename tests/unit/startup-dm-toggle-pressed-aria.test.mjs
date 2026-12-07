/**
 * Regression (WCAG 4.1.2): the "Set as startup conversation" toggle mirrored
 * its on/off state only into the visual .active class (plus a title string).
 * Assistive tech therefore announced a static button and never saw the state
 * move when a DM was pinned or unpinned as the startup default. Scalar/attribute
 * assertions only: mock setAttribute objects and source-text checks, no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setStartupPressed } from '../../src/js/app/startup-dm-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setStartupPressed returns and writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setStartupPressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setStartupPressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
  assert.equal(setStartupPressed(null, true), 'true');
  assert.equal(setStartupPressed(undefined, false), 'false');
});

test('click toggle path keeps aria-pressed in sync', () => {
  const src = readFileSync(new URL('../../src/js/app/listeners-shell.js', import.meta.url), 'utf8');
  assert.equal(src.includes("import { setStartupPressed } from './startup-dm-aria.js';"), true, 'helper import');
  assert.equal(src.includes('setStartupPressed(e.currentTarget, false);'), true, 'unset path');
  assert.equal(src.includes('setStartupPressed(e.currentTarget, true);'), true, 'set path');
});

test('both channel-selection init paths keep aria-pressed in sync', () => {
  for (const rel of [
    '../../src/js/modules/servers/channels.js',
    '../../src/js/modules/servers/parts/server-channels-menus.js',
  ]) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes("startupBtn.classList.add('active');"), true, rel + ' visual on');
    assert.equal(src.includes("startupBtn.classList.remove('active');"), true, rel + ' visual off');
    assert.equal(src.includes('setStartupPressed(startupBtn, true);'), true, rel + ' aria on');
    assert.equal(src.includes('setStartupPressed(startupBtn, false);'), true, rel + ' aria off');
  }
});
