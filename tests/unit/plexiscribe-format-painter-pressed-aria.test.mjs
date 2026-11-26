/**
 * Regression (WCAG 4.1.2): the PlexiScribe Format Painter toggle mirrored its
 * armed state only into the visual `.active` class, leaving `aria-pressed`
 * absent and stale on every arm/clear. Scalar assertions only: mock
 * setAttribute objects and source-text checks, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setPainterPressed } from '../../src/js/plexiscribe/toolbar/painter-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setPainterPressed returns and writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setPainterPressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setPainterPressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
});

test('setPainterPressed tolerates a missing button', () => {
  assert.equal(setPainterPressed(null, true), 'true');
  assert.equal(setPainterPressed(undefined, false), 'false');
});

test('format painter button declares initial aria-pressed', () => {
  const src = readFileSync(new URL('../../src/js/plexiscribe/toolbar/tabs.js', import.meta.url), 'utf8');
  const lines = src.split('\n').filter((line) => line.includes('action: "format-painter"'));
  assert.equal(lines.length, 1, 'expected one format-painter button template');
  assert.equal(/"aria-pressed": "false"/.test(lines[0]), true, lines[0]);
});

test('both painter state paths keep aria-pressed in sync', () => {
  const src = readFileSync(new URL('../../src/js/plexiscribe/home-commands.js', import.meta.url), 'utf8');
  assert.equal(src.includes('setPainterPressed(painterBtn, false);'), true, 'disarm path');
  assert.equal(src.includes('setPainterPressed(btn, true);'), true, 'arm path');
});
