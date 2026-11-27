// A11Y regression: the PlexiStash creator dialog is opened by clicking a
// launcher control ("+ New", "New note" / "New link", "Upload") and is appended
// to document.body, far from the trigger in DOM order. Leaving focus on the
// trigger stranded keyboard users with no way to reach or dismiss the dialog
// without a long Tab tour back through the launcher. The dialog now moves
// focus to its Title field on open.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/suite/launcher/creators.js', import.meta.url),
  'utf8',
);

test('PlexiStash creator dialog is click-opened and mounted at end of body', () => {
  assert.ok(SRC.includes('export async function openStashCreator('), 'creator dialog entry point present');
  assert.ok(SRC.includes('document.body.appendChild(overlay);'), 'creator dialog appended to body');
});

test('click-opened PlexiStash creator dialog moves focus into the dialog', () => {
  const mountAt = SRC.indexOf('overlay.appendChild(dialog);');
  assert.ok(mountAt !== -1, 'dialog mount site present');
  const mountBlock = SRC.slice(mountAt, mountAt + 800);
  assert.ok(
    /dialog\.querySelector\('\[data-field="title"\]'\)\?\.focus\?\.\(\);/.test(mountBlock),
    'focus lands on the Title field when the dialog opens',
  );
});
