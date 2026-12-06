import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// An id written into a URLSearchParams / FormData entry must be wrapped in
// String(...). Both APIs coerce the value to text themselves, but they do it
// *after* the caller chose the value: if a snowflake ever arrives as a JS
// number (already rounded past 2**53), the coercion preserves the wrong
// number. String(...) at the call site makes the intent explicit and keeps
// every id-valued entry consistent with the query-string and FormData
// conventions elsewhere in the client.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function isIdKey(name) {
  return name === 'id' || /_ids?$/.test(name);
}

// `params.set('server_id', value)` / `formData.append("message_id", value)`
const PARAM_CALL =
  /\.(?:set|append)\(\s*(['"])([A-Za-z0-9_]+)\1\s*,\s*([^)]*)/g;
// `new URLSearchParams({ server_id: value, ... })`
const OBJECT_LITERAL = /new URLSearchParams\(\s*\{\s*([^}]*)/;
const LITERAL_ENTRY = /([A-Za-z0-9_]+)\s*:\s*([^,}]+)/g;

function findUnstringifiedParamIds(src, file = '<inline>') {
  const hits = [];
  src.split('\n').forEach((rawLine, index) => {
    if (rawLine.trimStart().startsWith('//')) return;
    const line = rawLine;

    let match;
    PARAM_CALL.lastIndex = 0;
    while ((match = PARAM_CALL.exec(line))) {
      const key = match[2];
      if (!isIdKey(key)) continue;
      const value = match[3].trim();
      if (/^String\s*\(/.test(value)) continue;
      hits.push({ file, line: index + 1, key, value, text: line.trim() });
    }

    const objectMatch = OBJECT_LITERAL.exec(line);
    if (objectMatch) {
      let entry;
      LITERAL_ENTRY.lastIndex = 0;
      while ((entry = LITERAL_ENTRY.exec(objectMatch[1]))) {
        const key = entry[1];
        if (!isIdKey(key)) continue;
        const value = entry[2].trim();
        if (/^String\s*\(/.test(value)) continue;
        hits.push({ file, line: index + 1, key, value, text: line.trim() });
      }
    }
  });
  return hits;
}

test('matcher flags un-wrapped id params but accepts String(...)', () => {
  assert.equal(
    findUnstringifiedParamIds('formData.append("message_id", messageId);').length,
    1,
  );
  assert.equal(
    findUnstringifiedParamIds('params.set("server_id", serverId);').length,
    1,
  );
  assert.equal(
    findUnstringifiedParamIds('params.set("server_id", String(serverId));').length,
    0,
  );
  assert.equal(
    findUnstringifiedParamIds('params.set("search", query);').length,
    0,
  );
  assert.equal(
    findUnstringifiedParamIds('params.set("version_id", String(versionId));').length,
    0,
  );
  // Constructor object literal
  assert.equal(
    findUnstringifiedParamIds('new URLSearchParams({ channel_id: channelId });').length,
    1,
  );
  assert.equal(
    findUnstringifiedParamIds(
      'new URLSearchParams({ channel_id: String(channelId) });',
    ).length,
    0,
  );
});

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

test('every id value in URLSearchParams/FormData is String(...)-wrapped', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findUnstringifiedParamIds(
      fs.readFileSync(file, 'utf8'),
      rel,
    )) {
      offenders.push(`${hit.file}:${hit.line}  ${hit.key} -> ${hit.value}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
