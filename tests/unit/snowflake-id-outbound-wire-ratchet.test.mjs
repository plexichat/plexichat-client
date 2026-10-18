import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { stringifySnowflakeIds, isIdKey } from '../../src/js/snowflakes.js';

// Outbound gateway frames travel as JSON. The browser's JSON.stringify keeps a
// JS Number exactly as rounded, so a numeric snowflake must be converted to a
// decimal string before it is serialized. The ``WebSocketManager.send`` funnel
// and the few raw ``WebSocket.send`` sites (voice signaling, PlexiScribe
// collaboration) apply the shared stringifier; this scans every raw send site
// so a new one cannot ship an un-normalized frame.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

function balanced(src, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) return src.slice(openIndex + 1, i);
    }
  }
  return src.slice(openIndex + 1);
}

/** Return every raw ``X.send(JSON.stringify(ARG))`` with its ARG. */
export function rawSendFrames(src, file = '<inline>') {
  const found = [];
  const re = /\.send\(\s*JSON\.stringify\s*\(/g;
  let match;
  while ((match = re.exec(src))) {
    // Open paren of JSON.stringify is the last char matched.
    const arg = balanced(src, match.index + match[0].length - 1).trim();
    const line = src.slice(0, match.index).split('\n').length;
    found.push({ file, line, arg });
  }
  return found;
}

export function findUnwrappedSendFrames(src, file = '<inline>') {
  return rawSendFrames(src, file).filter(
    (frame) => !/^stringifySnowflakeIds\s*\(/.test(frame.arg),
  );
}

test('stringifySnowflakeIds accepts id keys and leaves other values alone', () => {
  assert.equal(isIdKey('id'), true);
  assert.equal(isIdKey('channel_id'), true);
  assert.equal(isIdKey('recipient_ids'), true);
  // The server's is_id_field also matches camelCase id keys; the client must
  // mirror it so a camelCase snowflake cannot round silently if one is ever
  // put on the wire. Only the capital-I forms match, so plain words ending in
  // "id"/"ids" still fall through.
  assert.equal(isIdKey('channelId'), true);
  assert.equal(isIdKey('recipientIds'), true);
  assert.equal(isIdKey('valid'), false);
  assert.equal(isIdKey('grid'), false);
  assert.equal(isIdKey('sdp_mid'), false);
  assert.equal(isIdKey('timestamp'), false);

  // A camelCase numeric snowflake is stringified, not left as a Number.
  // 2**53 is the largest exactly-representable integer, so the expected
  // string is not itself a JS rounding artifact.
  assert.deepEqual(stringifySnowflakeIds({ channelId: 9007199254740992 }), {
    channelId: '9007199254740992',
  });

  // An id that is already the exact decimal string round-trips unchanged.
  assert.deepEqual(stringifySnowflakeIds({ id: '9007199254740993' }), {
    id: '9007199254740993',
  });
  // A numeric id is coerced to a string (its value is whatever JS held).
  assert.deepEqual(stringifySnowflakeIds({ channel_id: 42 }), {
    channel_id: '42',
  });
  assert.deepEqual(
    stringifySnowflakeIds({
      channel_id: '9007199254740993',
      target_user_id: '9007199254740995',
      recipient_ids: ['9007199254740997', 42],
      timestamp: 1700000000000,
      speaking: true,
      sdp_mid: '0',
      candidate: { nested: { user_id: '9007199254741001' } },
    }),
    {
      channel_id: '9007199254740993',
      target_user_id: '9007199254740995',
      recipient_ids: ['9007199254740997', '42'],
      // Non-id keys (and their numbers/booleans) are untouched.
      timestamp: 1700000000000,
      speaking: true,
      sdp_mid: '0',
      candidate: { nested: { user_id: '9007199254741001' } },
    },
  );

  // null / undefined ids are preserved rather than turned into "null".
  assert.deepEqual(stringifySnowflakeIds({ id: null, channel_id: undefined }), {
    id: null,
    channel_id: undefined,
  });

  // The caller's object is never mutated.
  const original = { id: '9007199254740993' };
  stringifySnowflakeIds(original);
  assert.equal(original.id, '9007199254740993');
  assert.equal(typeof original.id, 'string');
});

test('matcher flags a raw frame but accepts a normalized one', () => {
  assert.equal(
    findUnwrappedSendFrames('ws.send(JSON.stringify({ op: 1, d: { channel_id: x } }));').length,
    1,
  );
  assert.equal(
    findUnwrappedSendFrames(
      'ws.send(JSON.stringify(stringifySnowflakeIds({ op: 1, d: { channel_id: x } })));',
    ).length,
    0,
  );
});

test('every raw websocket send normalizes its frame first', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const frame of findUnwrappedSendFrames(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${frame.file}:${frame.line}  -> ${frame.arg}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
