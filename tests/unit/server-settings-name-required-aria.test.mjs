// WCAG 3.3.2 / 4.1.2 regression: the Server Settings "Server Name" field is
// mandatory (native `required`) but did not expose that requiredness to
// assistive technology with aria-required="true". Scalar source/attribute
// assertions only -- no happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url), 'utf8');

function nameInput(src) {
  const m = src.match(/<input\b[^>]*\bid\s*=\s*"edit-server-name"[^>]*>/i);
  return m ? m[0] : '';
}

test('Server Name field keeps its native required attribute', () => {
  const input = nameInput(SRC);
  assert.ok(input, 'expected #edit-server-name input in server-settings-ui.js');
  assert.match(input, /\brequired(?=\s|>)/i, 'field must remain natively required');
});

test('Server Name field exposes requiredness to assistive tech', () => {
  const input = nameInput(SRC);
  assert.match(input, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
});
