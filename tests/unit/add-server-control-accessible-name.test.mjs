// A11y: the rail's "+" add-server control is the sole entry point to the
// create-server and join-server dialogs. It was glyph-only (ph-plus) with a
// title but no explicit accessible name. Assert the rendered markup carries a
// scalar, accurate aria-label. No happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');

function controlTag() {
  const match = source.match(/<div\b[^>]*\bid="add-server-btn"[^>]*>/s);
  assert.ok(match, 'the add-server "+" control must be rendered');
  return match[0];
}

test('add-server control is glyph-only', () => {
  const tag = controlTag();
  assert.match(tag, /\bclass="server-item add-server"/);
  assert.match(tag, /title="Create or Join a Server"/);
  const body = source.match(/id="add-server-btn"[^>]*>\s*([\s\S]*?)<\/div>/);
  assert.ok(body, 'add-server control must have a body');
  assert.match(body[1], /<i class="ph ph-plus"><\/i>/);
  assert.equal(/[A-Za-z]/.test(body[1].replace(/<[^>]*>/g, '')), false,
    'control body is glyph-only (no visible text)');
});

test('add-server control exposes an accurate accessible name', () => {
  assert.match(controlTag(), /\baria-label="Add a server"/);
});

test('add-server control is wired to the add-server modal', () => {
  const js = readFileSync(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8');
  assert.match(js, /getElementById\("add-server-btn"\)\?\.addEventListener\("click"/);
  assert.match(js, /openModal\("add-server-modal"\)/);
});
