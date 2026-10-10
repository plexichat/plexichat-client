import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseSuiteHash,
  safeRouteValue,
  suiteHash,
  stripSuiteRoute,
} from '../../src/js/suite/shared/navigation.js';

// Deep links carry snowflake ids in the URL fragment/query (server=, channel=,
// conversation=, workbook=/item=/artifact=) and in path segments
// (/app/servers/<id>/channels/<id>, /add-friend/<id>). A URL value is always a
// string, so the parser must keep it that way: coercing it through
// Number/parseInt/parseFloat rounds a 64-bit id past 2**53 and the app then
// opens the wrong channel, workbook or friend.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const BIG = '9007199254740993'; // 2**53 + 1
const BIG2 = '9007199254740995';
const BIG3 = '9007199254740997';
const BIG4 = '9007199254740999';

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

const ID_EXPR =
  '(?:[a-zA-Z_$][\\w$.]*\\.(?:id|[a-z][a-zA-Z]*_id)|[a-z][a-zA-Z_]*_id|snowflake_id)';
const ID_RE = new RegExp(`(?:^|[^\\w$])${ID_EXPR}(?:[^\\w$]|$)`);
// A URL-derived value: `params.get('channel')`, `urlParams.get('id')`, ...
const URL_GET_RE = /[\w$.]*(?:params|urlParams|searchParams|query)\.get\s*\(/;

/** Flag numeric coercion of an id or a URL-param value. */
export function findUnsafeRouteCoercion(src, file = '<inline>') {
  const hits = [];
  // ``BigInt(...)`` is precision-preserving and is the SAFE pattern for
  // comparing snowflakes; only lossy float coercions are flagged.
  const call = /\b(Number|parseInt|parseFloat)\s*\(/g;
  let match;
  while ((match = call.exec(src))) {
    const openIndex = match.index + match[0].length - 1;
    let depth = 0;
    let end = src.length;
    for (let i = openIndex; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const arg = src.slice(openIndex + 1, end).trim();
    if (!ID_RE.test(arg) && !URL_GET_RE.test(arg)) continue;
    const line = src.slice(0, match.index).split('\n').length;
    hits.push({ file, line, arg });
  }
  return hits;
}

test('matcher flags coercion of ids and url params, not of cell coordinates', () => {
  assert.equal(findUnsafeRouteCoercion('const id = Number(params.get("channel"));').length, 1);
  assert.equal(findUnsafeRouteCoercion('const id = parseInt(params.get("id"));').length, 1);
  assert.equal(findUnsafeRouteCoercion('const n = Number(user_id);').length, 1);
  assert.equal(
    findUnsafeRouteCoercion('const id = Number(decodeURIComponent(match[1]));').length,
    0,
  );
  // Spreadsheet cell coordinates are numbers, not snowflakes — not flagged.
  assert.equal(findUnsafeRouteCoercion('const row = Number(match[2]) - 1;').length, 0);
  assert.equal(findUnsafeRouteCoercion('const x = parseFloat(value);').length, 0);
  // BigInt preserves the exact 64-bit value and must never be flagged.
  assert.equal(findUnsafeRouteCoercion('const id = BigInt(message_id);').length, 0);
  assert.equal(findUnsafeRouteCoercion('const id = BigInt(m.id);').length, 0);
});

test('deep-link parser preserves big ids exactly as strings', () => {
  assert.equal(safeRouteValue(BIG), BIG);
  assert.equal(typeof safeRouteValue(BIG), 'string');

  const route = parseSuiteHash(
    `#app=plexisum&workbook=${BIG}&server=${BIG2}&channel=${BIG3}&conversation=${BIG4}`,
  );
  assert.equal(route.objectId, BIG);
  assert.equal(route.serverId, BIG2);
  assert.equal(route.channelId, BIG3);
  assert.equal(route.conversationId, BIG4);
  for (const value of [route.objectId, route.serverId, route.channelId, route.conversationId]) {
    assert.equal(typeof value, 'string');
  }

  // The ``item`` param is used by PlexiStash.
  const stash = parseSuiteHash(`#app=plexistash&item=${BIG}`);
  assert.equal(stash.objectId, BIG);

  // Building a hash round-trips the exact id, never a rounded number.
  const hash = suiteHash({
    appId: 'plexisum',
    objectId: BIG,
    context: { serverId: BIG2, channelId: BIG3 },
  });
  assert.ok(hash.includes(`workbook=${BIG}`), hash);
  assert.ok(hash.includes(`server=${BIG2}`), hash);
  assert.ok(hash.includes(`channel=${BIG3}`), hash);

  const stripped = stripSuiteRoute(`#app=plexisum&workbook=${BIG}&server=${BIG2}`);
  assert.ok(stripped.includes(`server=${BIG2}`), stripped);
});

test('no client code coerces a route id or url param through Number/parseInt', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findUnsafeRouteCoercion(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line}  -> ${hit.arg}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
