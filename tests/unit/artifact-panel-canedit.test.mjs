import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

// artifact-panel.js touches window at import time (it publishes
// window.ArtifactPanel); provide the happy-dom globals like the other
// artefact unit tests do.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

await import('../../src/js/artifact-panel.js');
const { canEdit } = window.ArtifactPanel;

const panelSource = fs.readFileSync(
  new URL('../../src/js/artifact-panel.js', import.meta.url),
  'utf8',
);

function withState(currentUser, currentServer) {
  window.AppState = { currentUser, currentServer };
}

// M4 parity: the shared panel's canEdit used to `return true` when
// AppState.currentUser was missing, and ignored the server's per-artifact
// `my_permissions` projection. Every sibling implementation (artifact-editor,
// plexiscribe, plexiscript, whiteboard) and resolveArtifactCanDelete already
// fail closed; the shared public API must not be the odd one out.

test('unknown viewer is never editable (fail closed)', () => {
  withState(undefined, undefined);
  assert.equal(canEdit({ id: '1', author_id: '111' }), false);
  assert.equal(canEdit({ id: '1', author_id: '111', my_permissions: {} }), false);
  assert.equal(canEdit(null), false);
});

test('server projection can_edit === true grants edit', () => {
  withState({ id: '222' }, null);
  assert.equal(
    canEdit({ id: '1', author_id: '111', my_permissions: { can_edit: true } }),
    true,
  );
});

test('explicit server denial wins even for the author', () => {
  withState({ id: '111' }, null);
  assert.equal(
    canEdit({ id: '1', author_id: '111', my_permissions: { can_edit: false } }),
    false,
  );
});

test('a present projection without can_edit is not editable', () => {
  withState({ id: '111' }, null);
  assert.equal(
    canEdit({ id: '1', author_id: '111', my_permissions: { can_view: true } }),
    false,
  );
});

test('author falls back to the String() author match', () => {
  withState({ id: '111' }, null);
  assert.equal(canEdit({ id: '1', author_id: '111' }), true);
  assert.equal(canEdit({ id: '1', author_id: 111 }), true);
  assert.equal(canEdit({ id: '1', author_id: '222' }), false);
});

test('a server artifact.edit grant falls back through both shapes', () => {
  withState({ id: '222', permissions: { 'artifact.edit': true } }, null);
  assert.equal(canEdit({ id: '1', author_id: '111' }), true);

  withState({ id: '222', server_permissions: { 'artifact.edit': true } }, null);
  assert.equal(canEdit({ id: '1', author_id: '111' }), true);

  withState({ id: '222' }, { permissions: { 'artifact.edit': true } });
  assert.equal(canEdit({ id: '1', author_id: '111' }), true);
});

test('no grant anywhere is read-only', () => {
  withState({ id: '222' }, { permissions: {} });
  assert.equal(canEdit({ id: '1', author_id: '111' }), false);
});

// --- Static pin: no fail-open branch may come back -------------------------

test('the shared panel canEdit has no missing-user fail-open branch', () => {
  const start = panelSource.indexOf('function canEdit(artifact) {');
  assert.ok(start !== -1, 'canEdit function present');
  const block = panelSource.slice(start, start + 1500);
  assert.match(block, /if \(!me\) return false;/);
  assert.doesNotMatch(block, /if \(!me\) return true/);
  assert.match(block, /my_permissions/);
});
