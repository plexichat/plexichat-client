import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

// api/artifacts.js -> core.js touches window/localStorage at import time;
// provide the happy-dom globals like api-cycle.test.mjs does.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { resolveArtifactCanDelete } = await import('../../src/js/api/artifacts.js');

const artifactsPane = fs.readFileSync(new URL('../../src/js/artifacts.js', import.meta.url), 'utf8');
const workspace = fs.readFileSync(
  new URL('../../src/js/suite/shared/artifact-workspace.js', import.meta.url),
  'utf8',
);

// M42: the Delete button was always visible (canDelete hardcoded true), so
// every viewer was offered a delete the server then rejected with 403. The
// gate is resolveArtifactCanDelete: server my_permissions.can_delete when
// present, otherwise a strict String() author match. can_edit never implies
// delete; unknown viewers are read-only.

// --- Behavioral: the canonical gate ----------------------------------------

test('viewer without permissions cannot delete', () => {
  const artifact = { id: '9007199254740993', author_id: '111', my_permissions: { can_delete: false } };
  assert.equal(resolveArtifactCanDelete(artifact, { id: '222' }), false);
});

test('viewer with no permission projection and no authorship cannot delete', () => {
  const artifact = { id: '9007199254740993', author_id: '111' };
  assert.equal(resolveArtifactCanDelete(artifact, { id: '222' }), false);
});

test('viewer with an explicit server delete grant can delete', () => {
  const artifact = { id: '1', author_id: '111', my_permissions: { can_delete: true } };
  assert.equal(resolveArtifactCanDelete(artifact, { id: '222' }), true);
});

test('author can delete via String() match across numeric/string id shapes', () => {
  const artifact = { id: '1', author_id: 222 };
  assert.equal(resolveArtifactCanDelete(artifact, { id: '222' }), true);
});

test('large snowflake author IDs compare exactly as strings', () => {
  const artifact = { id: '9', author_id: '9007199254740993' };
  assert.equal(resolveArtifactCanDelete(artifact, { id: '9007199254740993' }), true);
  assert.equal(resolveArtifactCanDelete(artifact, { id: '9007199254740992' }), false);
});

test('explicit server denial wins even for the author (fail-closed)', () => {
  const artifact = { id: '1', author_id: '222', my_permissions: { can_delete: false } };
  assert.equal(resolveArtifactCanDelete(artifact, { id: '222' }), false);
});

test('can_edit without can_delete does not grant delete', () => {
  const artifact = { id: '1', author_id: '111', my_permissions: { can_edit: true } };
  assert.equal(resolveArtifactCanDelete(artifact, { id: '222' }), false);
});

test('unknown viewer without a server grant cannot delete', () => {
  const artifact = { id: '1', author_id: '111' };
  assert.equal(resolveArtifactCanDelete(artifact, null), false);
  assert.equal(resolveArtifactCanDelete(artifact, undefined), false);
});

test('malformed artifacts fail closed', () => {
  assert.equal(resolveArtifactCanDelete(null, { id: '1' }), false);
  assert.equal(resolveArtifactCanDelete(undefined, { id: '1' }), false);
  assert.equal(resolveArtifactCanDelete({ id: '1' }, { id: '1' }), false);
});

// --- Static pins: both delete surfaces use the canonical gate ---------------

test('artifacts pane routes the detail-modal delete button through the gate', () => {
  assert.match(artifactsPane, /resolveArtifactCanDelete\(/);
  assert.match(artifactsPane, /deleteBtn\.classList\.toggle\("hidden", !canDelete\)/);
  assert.doesNotMatch(artifactsPane, /canDelete\s*=\s*true/);
});

test('suite workspace omits (not hides) the Delete action without a grant', () => {
  assert.match(workspace, /resolveArtifactCanDelete\(/);
  // renderWorkspaceHeader renders every `actions` entry unconditionally, so
  // the Delete entry must be spread in conditionally — a `hidden` flag would
  // be a no-op and reintroduce the always-visible button.
  assert.match(workspace, /\.\.\.\(canDeleteWorkspace/);
  assert.match(workspace, /label: 'Delete'/);
});
