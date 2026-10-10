import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// An id interpolated into a URL query string must be encodeURIComponent-wrapped
// so the value cannot inject `&`/`=` and truncate or rewrite the query. (Path
// segments are left raw: the server validates them as SnowflakeIDParam and a
// snowflake is always digits, but a query value is built by the client and can
// be shaped by whatever the caller passes.)

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

// `?server_id=${expr}` / `&conversation_id=${expr}` / `?..._ids=${expr}`
const QUERY_ID = /[?&][a-zA-Z_]*_?ids?=\$\{([^}]*)\}/g;

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

export function findUnencodedQueryIds(src, file = '<inline>') {
  const hits = [];
  src.split('\n').forEach((rawLine, index) => {
    if (rawLine.trimStart().startsWith('//')) return;
    let match;
    QUERY_ID.lastIndex = 0;
    while ((match = QUERY_ID.exec(rawLine))) {
      const expr = match[1].trim();
      if (/^encodeURIComponent\s*\(/.test(expr)) continue;
      hits.push({ file, line: index + 1, expr, text: rawLine.trim() });
    }
  });
  return hits;
}

test('matcher flags an unencoded query id but accepts encodeURIComponent', () => {
  assert.equal(findUnencodedQueryIds('url += `&server_id=${serverId}`;').length, 1);
  assert.equal(
    findUnencodedQueryIds(
      'url += `&server_id=${encodeURIComponent(String(serverId))}`;',
    ).length,
    0,
  );
  assert.equal(findUnencodedQueryIds('url += `&limit=${limit}`;').length, 0);
});

test('every URL query-string id is encodeURIComponent-wrapped', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findUnencodedQueryIds(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line}  ${hit.text}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
