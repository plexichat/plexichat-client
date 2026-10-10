import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Snowflake ids cross the wire as decimal strings but the DOM hands them back
// from `dataset` and some call sites carry numbers. A loose `==` / `!=`
// between two id values will coerce a 64-bit id through Number and compare the
// rounded result, silently missing the match (e.g. a passkey rename finding no
// row). Id comparisons must normalize with String(...) and compare strictly.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const ID_TOKEN = /(?:^|[^\w$])(id|[a-z][a-zA-Z]*_id|[a-zA-Z]+Id|[a-z][a-zA-Z]*ID|snowflake)(?:[^\w$]|$)/;

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

function stripLiterals(line) {
  return line
    .replace(/\/\/.*$/, '')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

export function findLooseIdComparisons(src, file = '<inline>') {
  const hits = [];
  src.split('\n').forEach((rawLine, index) => {
    const line = stripLiterals(rawLine);
    // A loose `==` / `!=` (not `===` / `!==`).
    const match = line.match(/^(.*?[^=!<>])(==|!=)([^=].*)$/);
    if (!match) return;
    const left = match[1];
    const right = match[3];
    // Comparing to null/undefined/booleans is idiomatic and id-safe.
    if (/^\s*(null|undefined|true|false)\b/.test(right)) return;
    if (ID_TOKEN.test(left) || ID_TOKEN.test(right)) {
      hits.push({ file, line: index + 1, text: rawLine.trim() });
    }
  });
  return hits;
}

test('matcher flags loose id equality but not strict or null checks', () => {
  assert.equal(findLooseIdComparisons('if (pk.id == passkeyId) {}').length, 1);
  assert.equal(findLooseIdComparisons('if (msg.id != other.id) {}').length, 1);
  assert.equal(findLooseIdComparisons('if (pk.id === passkeyId) {}').length, 0);
  assert.equal(findLooseIdComparisons('if (user.id == null) {}').length, 0);
  assert.equal(findLooseIdComparisons('if (a == 1) {}').length, 0);
});

test('no client JS compares id values with loose equality', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findLooseIdComparisons(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line}  ${hit.text}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
