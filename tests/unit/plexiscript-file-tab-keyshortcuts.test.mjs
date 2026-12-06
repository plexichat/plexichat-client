// PlexiScript file tabs are reorderable with Alt+Arrow, but the shortcut was
// only discoverable through a `title` tooltip, which assistive technology does
// not reliably announce when the tab receives keyboard focus. The tab must
// advertise the same keyboard alternative via aria-keyshortcuts so screen-
// reader users can discover it without a mouse.
// Scalar/attribute source assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/plexiscript/project-files.js', import.meta.url),
  'utf8',
);

test('the draggable file tab advertises its Alt+Arrow reorder shortcut', () => {
  assert.match(
    SRC,
    /setAttribute\(\s*["']aria-keyshortcuts["']\s*,\s*["']Alt\+Arrow(?:Up|Left|Down|Right)(?:\s+Alt\+Arrow(?:Up|Left|Down|Right))+["']\s*\)/,
    'the tab sets a non-empty aria-keyshortcuts value with Alt+Arrow chords',
  );
});

test('all four reorder directions are advertised and match the handler', () => {
  const match = SRC.match(
    /setAttribute\(\s*["']aria-keyshortcuts["']\s*,\s*["']([^"']+)["']\s*\)/,
  );
  assert.ok(match, 'aria-keyshortcuts is set on the file tab');
  const chords = match[1].trim().split(/\s+/);
  for (const chord of ['Alt+ArrowUp', 'Alt+ArrowLeft', 'Alt+ArrowDown', 'Alt+ArrowRight']) {
    assert.equal(chords.includes(chord), true, `${chord} is advertised`);
  }
  assert.match(SRC, /keyEvent\.altKey && \(/, 'an Alt-modified handler exists');
  assert.match(SRC, /keyEvent\.key === ["']ArrowUp["']/, 'ArrowUp is handled');
  assert.match(SRC, /keyEvent\.key === ["']ArrowLeft["']/, 'ArrowLeft is handled');
  assert.match(SRC, /keyEvent\.key === ["']ArrowDown["']/, 'ArrowDown is handled');
  assert.match(SRC, /keyEvent\.key === ["']ArrowRight["']/, 'ArrowRight is handled');
});
