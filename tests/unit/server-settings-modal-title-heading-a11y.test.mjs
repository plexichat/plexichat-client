// Accessibility regression (WCAG 1.3.1 / 2.4.6): the server settings dialog
// exposed its visible title as an <h3> while every other modal title in the
// app is an <h2>, and its tab panels headed themselves at <h2>. That skipped
// heading level 2 for the dialog title and disagreed with the modal-title
// convention. Scalar / attribute assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const JS_URL = new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url);
const CSS_URL = new URL('../../src/css/layout/sidebar.css', import.meta.url);

function src() { return readFileSync(JS_URL, 'utf8'); }

test('server settings dialog title is an h2, not a level-skipping h3', () => {
  const s = src();
  assert.match(s, /<h2 id="settings-server-name">Server Settings<\/h2>/,
    'visible dialog title must be an h2');
  assert.doesNotMatch(s, /<h3 id="settings-server-name">/,
    'no h3 title may remain in the dialog header');
});

test('the dialog title is the first heading in the modal shell', () => {
  const s = src();
  const modalStart = s.indexOf("modal.id = 'server-settings-modal'");
  assert.ok(modalStart >= 0, 'server-settings modal shell must be defined');
  const titleStart = s.indexOf('<h2 id="settings-server-name">Server Settings</h2>');
  assert.ok(titleStart > modalStart, 'title must live inside the modal shell');
  assert.doesNotMatch(s.slice(modalStart, titleStart), /<h[1-6]\b/,
    'no heading may precede the dialog title (no heading-level skip)');
});

test('h2 matches the sibling modal-title convention', () => {
  const s = src();
  assert.match(s, /<h2>Server Overview<\/h2>/,
    'panel headings share the h2 level with the dialog title');
  assert.match(s, /<h2>Channel Settings<\/h2>/,
    'second panel heading also uses h2');
});

test('sidebar CSS targets the h2 title, leaving no stale h3 selector', () => {
  const css = readFileSync(CSS_URL, 'utf8');
  assert.match(css, /\.server-settings-header h2 \{/,
    'CSS must style the retargeted h2 title');
  assert.doesNotMatch(css, /\.server-settings-header h3/,
    'stale h3 selector must not remain');
});
