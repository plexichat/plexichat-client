import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Outbound gateway payloads travel as JSON, and the browser's JSON.stringify
// keeps a JS Number exactly as rounded. Snowflake ids exceed
// Number.MAX_SAFE_INTEGER, so every id the client puts on the wire must be the
// exact decimal string. websocket.js is the one funnel for client -> server
// frames; this ratchet guards it so a new send helper cannot ship a raw
// numeric id.

const SRC = fileURLToPath(new URL('../../src/js/websocket.js', import.meta.url));
const source = fs.readFileSync(SRC, 'utf8');

// snake_case id keys (channel_id, artifact_id, workbook_id, ...). camelCase
// properties like `sessionId` / `clientId` are local fields, not wire ids.
const ID_KEY = /(?:^|[{,\s])([a-z][a-z0-9_]*_id|id)\s*:\s*([^,}\n]+)/g;

// Keys whose value is an opaque token rather than a snowflake.
const STRING_TOKEN_KEYS = new Set(['session_id']);

function idAssignments() {
  const out = [];
  let match;
  while ((match = ID_KEY.exec(source))) {
    const line = source.slice(0, match.index).split('\n').length;
    out.push({ key: match[1], value: match[2].trim(), line });
  }
  return out;
}

test('the scanner sees the known outbound id keys', () => {
  const keys = new Set(idAssignments().map((a) => a.key));
  for (const expected of ['channel_id', 'artifact_id', 'workbook_id', 'session_id']) {
    assert.ok(keys.has(expected), `expected to find ${expected} in websocket.js`);
  }
});

test('every outbound gateway id is stringified, never a raw number', () => {
  const offenders = [];
  for (const { key, value, line } of idAssignments()) {
    if (STRING_TOKEN_KEYS.has(key)) continue;
    // The value must be an explicit String(...) conversion. A bare identifier
    // or Number()/Math.* would let a numeric id reach JSON.stringify.
    if (!/^String\(/.test(value)) {
      offenders.push(`websocket.js:${line}  ${key}: ${value}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
