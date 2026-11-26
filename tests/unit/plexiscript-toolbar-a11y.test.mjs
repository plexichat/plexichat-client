// Regression: the PlexiScript editor toolbar is a container of many icon
// buttons and grouped controls. It must expose the ARIA toolbar role and an
// accessible name so assistive tech announces it as one named toolbar rather
// than an unlabelled pile of buttons. Scalar string assertions only: no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE = new URL('../../src/js/plexiscript/toolbar.js', import.meta.url);

test('PlexiScript toolbar container declares role="toolbar" and an accessible name', () => {
  const src = readFileSync(SOURCE, 'utf8');

  assert.ok(
    src.includes('<div class="plexiscript-toolbar" id="'),
    'toolbar container markup is present',
  );
  assert.ok(
    src.includes('-toolbar" role="toolbar" aria-label="Editor toolbar">'),
    'toolbar container must expose role="toolbar" and aria-label="Editor toolbar"',
  );
  assert.doesNotMatch(
    src,
    /<div class="plexiscript-toolbar" id="[^\"]*-toolbar">/,
    'unlabelled toolbar container markup must be gone',
  );
});
