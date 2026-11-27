// Accessibility regression (WCAG 1.3.1 / 2.4.1): the server-settings dialog is
// appended to <body> of app.html, which already exposes <main id="main-content">.
// The dialog therefore emitted a SECOND main landmark, so "jump to main" in a
// screen reader could land inside a modal instead of the page's primary region.
// The dialog content wrapper is now a named region landmark instead.
// Scalar/attribute source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = readFileSync(path.join(ROOT, 'src/js/modules/servers/parts/server-settings-ui.js'), 'utf8');
const APP = readFileSync(path.join(ROOT, 'src/app.html'), 'utf8');

test('app shell owns exactly one main landmark', () => {
  const mains = APP.match(/<main\b[^>]*>/gi) || [];
  assert.equal(mains.length, 1, 'app.html must expose exactly one <main>');
});

test('server settings dialog does not emit a second main landmark', () => {
  assert.doesNotMatch(SRC, /<main\b/i,
    'the dialog markup must not contain a second <main> landmark');
});

test('server settings content wrapper is a named region landmark', () => {
  const m = SRC.match(/<(?:div|section)\b[^>]*\bclass=["'][^"']*\bserver-settings-main\b[^>]*>/i);
  assert.ok(m, 'server settings content wrapper is rendered');
  assert.match(m[0], /\brole=["']region["']/i, 'content wrapper must be a region landmark');
  const label = m[0].match(/\baria-label=["']([^"']+)["']/i);
  assert.ok(label, 'content wrapper must expose an accessible name');
  assert.match(label[1], /settings/i, 'accessible name identifies the settings region');
  assert.match(m[0], /\btabindex=["']-1["']/i, 'content wrapper must be programmatically focusable');
});
