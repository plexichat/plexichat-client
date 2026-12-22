import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reports = fs.readFileSync(
  new URL('../../src/js/features/reports.js', import.meta.url),
  'utf8',
);

// PlexiAPI.request resolves with ``{error}`` rather than throwing, so a caller
// has to read the failure from the result. The audit-log server filter did not:
// on a refused request ``res.entries`` was undefined and the error object
// itself was handed to ``_renderAuditLogEntries``, whose ``entries.map`` threw
// a TypeError, leaving the list stale and the filter unresponsive. The handler
// now answers the error first, the way the opening fetch already did.

/** The body of the audit-log reload helper the change handler calls. */
function changeHandler() {
  const start = reports.indexOf('const reloadAuditLogs = async () => {');
  assert.ok(start !== -1, 'the audit-log reload helper is present');
  const end = reports.indexOf('\n        };', start);
  assert.ok(end !== -1, 'the reload helper has a body');
  return reports.slice(start, end);
}

test('the audit-log filter reads the error result before rendering', () => {
  const handler = changeHandler();
  const guard = handler.indexOf('res.error');
  const render = handler.indexOf('_renderAuditLogEntries');
  assert.ok(guard !== -1, 'the handler inspects res.error');
  assert.ok(render !== -1, 'the handler renders the entries');
  assert.ok(guard < render, 'the error is answered before the list is rendered');
  assert.match(handler, /return;/, 'the error branch returns before rendering');
});

test('the failure surfaces to the user instead of a silent throw', () => {
  assert.match(changeHandler(), /showToast\('Failed to load audit logs: '/);
});
