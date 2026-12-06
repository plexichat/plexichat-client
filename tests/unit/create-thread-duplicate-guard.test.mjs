// UX-41 regression: "Create thread from message" feedback.
// The Create button used to be cloned AFTER the handler was declared, so the
// handler disabled/textContent-changed the detached node while the listener
// lived on the live clone: no busy state, no re-entry guard, and a second
// click could start a second create. The live button now owns the guard and
// the busy state, the finally path restores it even on a thrown error, and
// both failure shapes still surface an announced (assertive) error toast.
// Plain-stub, scalar/source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = execFileSync(
  'git',
  ['show', 'HEAD:src/js/features/thread.js'],
  { cwd: root, encoding: 'utf8', env: { ...process.env } },
);

function createBlock() {
  const start = source.indexOf('export async function showCreateThreadModal');
  assert.ok(start !== -1, 'showCreateThreadModal exists');
  const end = source.indexOf('\nexport async function openThread', start);
  assert.ok(end > start, 'function boundary exists');
  return source.slice(start, end);
}

test('the live button owns the busy state and the duplicate-create guard', () => {
  const block = createBlock();
  const clone = block.match(/(?:const|let)\s+(\w+)\s*=\s*\w+\.cloneNode\(true\)/);
  assert.ok(clone, 'the cached button is cloned once to drop a stale listener');
  const live = clone[1];

  assert.match(
    block,
    new RegExp(`if \\(${live}\\.disabled\\)\\s*return;`),
    'a second click while a create is in flight is ignored',
  );
  assert.match(
    block,
    new RegExp(`${live}\\.disabled\\s*=\\s*true;\\s*${live}\\.textContent\\s*=\\s*'Creating`),
    'the in-flight busy state is applied to the clickable button',
  );
  assert.match(
    block,
    new RegExp(`finally\\s*\\{[^}]*${live}\\.disabled\\s*=\\s*false;[^}]*${live}\\.textContent\\s*=\\s*'Create'`),
    'finally restores the clickable button after success or failure',
  );
  assert.match(
    block,
    new RegExp(`${live}\\.addEventListener\\('click',\\s*handler\\)`),
    'the handler is attached to the same live button it guards',
  );
  assert.equal(
    /\.removeEventListener\('click',\s*handler\)/.test(block),
    false,
    'no retry-breaking listener removal on a detached node',
  );
});

test('thrown and refused creates both keep the announced error contract', () => {
  const block = createBlock();
  assert.match(
    block,
    /if \(res\.error\)\s*throw new Error\(res\.error\.message\)/,
    'a resolved {error} becomes the same failure path as a throw',
  );
  assert.match(
    block,
    /catch\(e\)\{\s*window\.showToast\('Failed: '\+e\.message,\s*'error'\);\s*\}/,
    'either failure is surfaced as an assertive error toast',
  );
});
