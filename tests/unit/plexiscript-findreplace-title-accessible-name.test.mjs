// A11y: PlexiScript's find bar renders its Replace / Replace All actions as
// short label-only buttons ("R", "All"). Their sole purpose lived in the
// `title` tooltip, which keyboard and screen-reader users never receive.
// Both buttons now expose an aria-label derived from that title.
// Plain-stub assertions only: scalar facts about the source text. No
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../../src/js/plexiscript/findreplace.js', import.meta.url),
  'utf8',
);

function buttonLine(title) {
  const needle = `title="${title}"`;
  const lines = source.split('\n').filter(
    (line) => line.includes('plexiscript-find-btn') && line.includes(needle),
  );
  assert.equal(lines.length, 1, `expected one find-bar button titled "${title}"`);
  return lines[0];
}

function ariaLabel(line) {
  const match = line.match(/aria-label="([^"]*)"/);
  return match ? match[1] : '';
}

test('Replace action is a label-only button whose title conveyed its purpose', () => {
  const line = buttonLine('Replace');
  assert.match(line, /title="Replace"/);
  assert.match(line, />R<\/button>/, 'visible label is only "R"');
  assert.equal(ariaLabel(line), 'Replace', 'accessible name mirrors the title');
});

test('Replace All action is a label-only button whose title conveyed its purpose', () => {
  const line = buttonLine('Replace All');
  assert.match(line, /title="Replace All"/);
  assert.match(line, />All<\/button>/, 'visible label is only "All"');
  assert.equal(ariaLabel(line), 'Replace All', 'accessible name mirrors the title');
});

test('every titled PlexiScript find-bar button exposes an aria-label', () => {
  const lines = source.split('\n').filter(
    (line) => line.includes('plexiscript-find-btn') && line.includes('title="'),
  );
  assert.ok(lines.length >= 5, 'find bar renders its titled button set');
  lines.forEach((line) => {
    assert.ok(ariaLabel(line), `titled find-bar button needs an accessible name: ${line.trim()}`);
  });
});
