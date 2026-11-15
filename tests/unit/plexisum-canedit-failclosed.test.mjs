import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workspace = fs.readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace.js', import.meta.url),
  'utf8',
);
const grid = fs.readFileSync(
  new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url),
  'utf8',
);

// PlexiSum is the only PlexiSuite surface that derived its initial edit state
// with `my_permissions?.can_edit !== false`, so a missing (or failed)
// permission projection was treated as a full edit grant while every sibling
// gate uses `=== true`. The workbook response is server-authoritative and the
// server is the one that must never claim more access than it enforces.

function canEditFrom(projection) {
  // Mirror of the state initializer so the comparison semantics are pinned.
  return projection?.can_edit === true;
}

test('an absent projection is read-only', () => {
  assert.equal(canEditFrom(undefined), false);
  assert.equal(canEditFrom(null), false);
  assert.equal(canEditFrom({}), false);
});

test('an explicit server grant is editable', () => {
  assert.equal(canEditFrom({ can_edit: true }), true);
});

test('an explicit server denial is read-only', () => {
  assert.equal(canEditFrom({ can_edit: false }), false);
});

test('the workspace initializer uses the fail-closed comparison', () => {
  assert.match(workspace, /canEdit: workbook\.my_permissions\?\.can_edit === true,/);
  assert.doesNotMatch(workspace, /canEdit: workbook\.my_permissions\?\.can_edit !== false,/);
});

test('the viewport refresh still adopts an explicit boolean', () => {
  assert.match(
    grid,
    /if \(typeof result\.can_edit === 'boolean'\) state\.canEdit = result\.can_edit;/
  );
});
