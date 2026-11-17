/**
 * Locks in the focused navigation lint: raw window.open / location targets in
 * the API + entry area must be literals or go through the validated helpers.
 */
/* global process */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const SCRIPT = resolve('scripts/check-secure-navigation.mjs');

function run(files) {
  const root = mkdtempSync(join(tmpdir(), 'secure-nav-'));
  try {
    for (const [path, content] of Object.entries(files)) {
      const full = join(root, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    return spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the real client security area passes the lint', () => {
  const result = spawnSync(process.execPath, [SCRIPT], {
    cwd: resolve('.'),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /literal or validated/);
});

test('non-literal window.open and location targets fail with file and line', () => {
  const result = run({
    'src/js/api/dynamic.js': [
      'export function go(url) {',
      '  window.open(url);',
      '  location.href = url;',
      '  location.assign(url);',
      '  return null;',
      '}',
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /api\/dynamic\.js:2 window\.open/);
  assert.match(result.stderr, /api\/dynamic\.js:3 location\.href/);
  assert.match(result.stderr, /api\/dynamic\.js:4 location\.assign/);
});

test('non-literal entry-point redirects are rejected too', () => {
  const result = run({
    'src/js/entry-custom.js': [
      'export function finish(target) {',
      "  window.location.replace(target);",
      '}',
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /entry-custom\.js:2 (?:window\.)?location\.replace/);
});

test('literal targets and validated helper calls pass', () => {
  const result = run({
    'src/js/api/ok.js': [
      "window.open('/help');",
      "window.location.href = '/index.html';",
      "location.assign('/app.html');",
      'navigateTo(target);',
      'openSafeUrl(target);',
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 0, result.stderr);
});

test('an explicit annotation allows an audited dynamic target', () => {
  const result = run({
    'src/js/api/audited.js': [
      'location.href = serverApprovedTarget; // lint-allow: secure-navigation',
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 0, result.stderr);
});

test('the central validated module may own the raw sinks', () => {
  const result = run({
    'src/js/api/url-safety.js': [
      'location.href = target;',
      'window.open(target);',
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 0, result.stderr);
});

test('comments and string literals do not create false positives', () => {
  const result = run({
    'src/js/entry-docs.js': [
      '// window.open(url) is dangerous; location.href = url is too.',
      "const example = \"location.href = attackerUrl\";",
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 0, result.stderr);
});
