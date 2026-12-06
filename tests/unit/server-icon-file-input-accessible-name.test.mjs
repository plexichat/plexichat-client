// A11y regression (WCAG 4.1.2): the "Server Icon" panel of the server-settings
// dialog renders a visually hidden <input type="file" id="server-icon-input">.
// It had no <label for>, no wrapping <label>, no aria-label and no
// aria-labelledby, so assistive tech announced an unnamed file picker.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const UI = readFileSync(
  process.env.PLEXICHAT_ZA229_UI
    || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

function fileInputTag(id) {
  const line = UI.split('\n').find((l) => l.includes('type="file"') && l.includes(`id="${id}"`));
  assert.ok(line, `server settings must render the ${id} file input`);
  const start = line.indexOf('<input');
  const end = line.indexOf('>', start);
  assert.ok(start >= 0 && end > start, 'the input tag must be present on that line');
  return line.slice(start, end + 1);
}

test('server icon file input markup carries an aria-label attribute', () => {
  assert.match(fileInputTag('server-icon-input'), /aria-label="Server icon"/,
    'the hidden picker must declare a programmatic accessible name');
});

test('the resolved accessible-name attribute is a non-empty scalar', () => {
  const win = new Window({ url: 'https://plexichat.example/settings.html' });
  win.document.body.innerHTML = fileInputTag('server-icon-input');
  const input = win.document.getElementById('server-icon-input');
  assert.ok(input, 'the rendered file input parses');
  assert.equal(input.getAttribute('type'), 'file');
  assert.equal(input.getAttribute('accept'), 'image/*');
  assert.equal(input.hasAttribute('hidden'), true, 'the picker stays visually hidden');
  const name = (input.getAttribute('aria-label') || '').trim();
  assert.equal(name, 'Server icon', 'aria-label must resolve to the picker name');
});
