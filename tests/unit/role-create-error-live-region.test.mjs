/**
 * A11y regression (WCAG 4.1.3 Status Messages): the Create/Edit Role modal's
 * inline #role-error node is the only inline feedback for the async
 * PlexiAPI.createRole()/updateRole() round-trip. The error branch wrote
 * "Failed to save role" (or the server's message) into that node purely
 * visually via textContent, with no role=alert and no aria-live, so the
 * outcome of the async action was never announced to screen readers. The node
 * now carries assertive alert semantics from creation.
 * Scalar / attribute assertions on raw source bytes only; no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url);

function src() { return readFileSync(SRC, 'utf8'); }

function errorTag() {
  const match = src().match(/<div[^>]*id="role-error"[^>]*>/);
  assert.ok(match, 'server-roles.js must define the #role-error node');
  return match[0];
}

test('role-error is an assertive alert region', () => {
  const tag = errorTag();
  assert.match(tag, /role="alert"/, 'inline error is an alert region');
  assert.match(tag, /aria-live="assertive"/, 'inline error is announced assertively');
});

test('exactly one live region and one role on the error node', () => {
  const tag = errorTag();
  assert.equal((tag.match(/aria-live/g) || []).length, 1, 'exactly one aria-live attribute');
  assert.equal((tag.match(/role=/g) || []).length, 1, 'exactly one role attribute');
});

test('the announced node still receives the async role-save error', () => {
  const code = src();
  assert.match(
    code,
    /await PlexiAPI\.updateRole\(serverId, roleId, data\)/,
    'edit path is an async round-trip',
  );
  assert.match(
    code,
    /await PlexiAPI\.createRole\(serverId, data\)/,
    'create path is an async round-trip',
  );
  assert.match(
    code,
    /const error = document\.getElementById\('role-error'\)/,
    'the handler resolves the announced inline node',
  );
  assert.match(
    code,
    /showRoleError\(result\.error\.message \|\| 'Failed to save role'\)/,
    'the async failure copy is written via showRoleError',
  );
  assert.match(
    code,
    /function showRoleError\(message\) \{[\s\S]*?error\.textContent = message \|\| ''/,
    'showRoleError writes into the announced #role-error node',
  );
});
