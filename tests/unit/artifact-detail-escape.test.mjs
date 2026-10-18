import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const artifacts = fs.readFileSync(new URL('../../src/js/artifacts.js', import.meta.url), 'utf8');

// L48: the artifact detail modal used to register a fresh document-level
// Escape listener on EVERY open and only removed it when Escape fired.
// Closing via the X button, overlay, or delete left one leaked listener
// behind per open, accumulating handlers that later fired closeModal on
// unrelated pages.

test('artifact detail modal uses an idempotent single Escape binding', () => {
  assert.match(artifacts, /let _artifactDetailEscapeBound = false;/);
  assert.match(artifacts, /function ensureDetailModalEscapeHandler\(\)/);
  assert.match(artifacts, /if \(_artifactDetailEscapeBound\) return;/);
});

test('openDetailModal no longer registers a per-open anonymous listener', () => {
  const start = artifacts.indexOf('function openDetailModal');
  const end = artifacts.indexOf('function togglePane');
  assert.ok(start !== -1 && end !== -1 && end > start, 'openDetailModal body found');
  const body = artifacts.slice(start, end);
  // The only keydown registration must be the idempotent helper call.
  assert.doesNotMatch(body, /document\.addEventListener\("keydown"/);
  assert.doesNotMatch(body, /onEscape/);
  assert.match(body, /ensureDetailModalEscapeHandler\(\);/);
});

test('no self-removing onEscape pattern remains anywhere in artifacts.js', () => {
  assert.doesNotMatch(artifacts, /removeEventListener\("keydown", onEscape\)/);
});
