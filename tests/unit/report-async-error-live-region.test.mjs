/**
 * A11y regression: the Report Content modal's inline #report-error node is the
 * only feedback for the async PlexiAPI.submitEnhancedReport() round-trip. The
 * server-failure and catch paths wrote the failure copy into that node purely
 * visually (textContent) with no role=alert and no aria-live, so screen-reader
 * users were never told the async report submission had failed. The node now
 * carries assertive alert semantics from creation, covering both paths.
 * Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/features/reports.js', import.meta.url);

function src() { return readFileSync(SRC, 'utf8'); }

function errorTag() {
  const match = src().match(/<div[^>]*id="report-error"[^>]*>/);
  assert.ok(match, 'reports.js must define the #report-error node');
  return match[0];
}

test('report-error is an assertive alert region', () => {
  const tag = errorTag();
  assert.match(tag, /role="alert"/, 'inline error is an alert region');
  assert.match(tag, /aria-live="assertive"/, 'inline error is announced assertively');
});

test('async report failures still write into the announced node', () => {
  const code = src();
  assert.match(
    code,
    /const errorEl = modal\.querySelector\('#report-error'\)/,
    'the submit handler resolves the announced inline node',
  );
  assert.match(
    code,
    /const result = await PlexiAPI\.submitEnhancedReport\(data\)/,
    'the handler awaits the async report submission',
  );
  assert.match(
    code,
    /errorEl\.textContent = result\.error\.message/,
    'the async server-failure copy is written into that node',
  );
  assert.match(
    code,
    /errorEl\.textContent = err\?\.message \|\| 'Failed to submit report'/,
    'the async catch copy is written into that node',
  );
});

test('exactly one live region and no nested announcer on the error node', () => {
  const tag = errorTag();
  assert.equal((tag.match(/aria-live/g) || []).length, 1, 'exactly one aria-live attribute');
  assert.equal((tag.match(/role=/g) || []).length, 1, 'exactly one role attribute');
});
