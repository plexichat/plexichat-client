import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// localStorage/sessionStorage serialize through JSON (strings stay strings),
// but a value that is already a rounded JS Number is stored rounded and comes
// back wrong forever. Every id-valued value written to storage must therefore
// be normalized with String(...). A `JSON.stringify(...)` collection of ids is
// accepted as-is, but an object literal inside it is inspected for id-keyed
// properties whose value is not String(...)-wrapped. All three write paths are
// covered for both storage areas: `.setItem(...)`, the
// `safeStorageSet(area, key, value)` helper, and direct assignment
// (`sessionStorage.foo = id`, `localStorage['k'] = id`).

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const ID_EXPR = '(?:[a-zA-Z_$][\\w$.]*\\.(?:id|[a-z][a-zA-Z]*_id)|[a-z][a-zA-Z_]*_id|snowflake_id)';

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

function balancedArg(src, openIndex) {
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

/** Split a call's arguments on top-level commas. */
function splitArgs(args) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of args) {
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

const ID_RE = new RegExp(`(?:^|[^\\w$])${ID_EXPR}(?:[^\\w$]|$)`);

// An id-keyed property inside a JSON.stringify(...) argument, e.g.
// JSON.stringify({ id: user.id, channel_id: channel.id }).
const ID_OBJECT_KEY = /(?:^|[{,\s])([a-z][a-z0-9_]*_id|id)\s*:\s*([^,}\]]+)/g;

/**
 * True when a JSON.stringify(...) argument embeds an id-keyed property whose
 * value is not String(...)-wrapped. A bare collection (`JSON.stringify(ids)` /
 * `JSON.stringify([...this.mutedChannels])`) is not inspected: the ids there
 * are opaque and conventionally already strings.
 */
function stringifyEmbedsRawId(value) {
  const call = value.match(/^JSON\.stringify\s*\(/);
  if (!call) return false;
  const inner = value.slice(call[0].length);
  ID_OBJECT_KEY.lastIndex = 0;
  let match;
  while ((match = ID_OBJECT_KEY.exec(inner))) {
    if (!/^String\s*\(/.test(match[2].trim())) return true;
  }
  return false;
}

function isUnsafeIdValue(value) {
  // A String(...) normalization is always safe.
  if (/^String\s*\(/.test(value)) return false;
  // A JSON.stringify(...) call is safe only when it does not embed a raw id.
  if (/^JSON\.stringify\s*\(/.test(value)) return stringifyEmbedsRawId(value);
  return ID_RE.test(value);
}

export function findUnsafeIdStorage(src, file = '<inline>') {
  const hits = [];
  const add = (index, key, value) => {
    const line = src.slice(0, index).split('\n').length;
    hits.push({ file, line, key, value });
  };

  let match;
  const setItem = /\.setItem\s*\(/g;
  while ((match = setItem.exec(src))) {
    const openIndex = match.index + match[0].length - 1;
    const args = splitArgs(balancedArg(src, openIndex));
    if (args.length < 2) continue;
    const value = args[1].trim();
    if (isUnsafeIdValue(value)) add(match.index, args[0].trim(), value);
  }

  // safeStorageSet(storage, key, value) — the guarded helper wrapping setItem.
  const safeSet = /safeStorageSet\s*\(/g;
  while ((match = safeSet.exec(src))) {
    const openIndex = match.index + match[0].length - 1;
    const args = splitArgs(balancedArg(src, openIndex));
    if (args.length < 3) continue;
    const value = args[2].trim();
    if (isUnsafeIdValue(value)) add(match.index, args[1].trim(), value);
  }

  // Direct assignment: localStorage.foo = id / sessionStorage['k'] = id.
  const assign =
    /(?:local|session)Storage(?:\.[A-Za-z_$][\w$]*|\[[^\]]+\])\s*=(?!=)\s*([^;]+)/g;
  while ((match = assign.exec(src))) {
    const value = match[1].trim();
    if (isUnsafeIdValue(value)) add(match.index, match[0].split('=')[0].trim(), value);
  }

  return hits;
}

test('matcher flags a raw id write but accepts stringified forms', () => {
  assert.equal(
    findUnsafeIdStorage("localStorage.setItem('k', settings.last_channel_id);").length,
    1,
  );
  assert.equal(
    findUnsafeIdStorage("localStorage.setItem('k', String(settings.last_channel_id));").length,
    0,
  );
  assert.equal(
    findUnsafeIdStorage("localStorage.setItem('k', JSON.stringify([...this.mutedChannels]));")
      .length,
    0,
  );
  // A JSON.stringify object literal that embeds a raw id is NOT safe...
  assert.equal(
    findUnsafeIdStorage("localStorage.setItem('k', JSON.stringify({ id: user.id }));")
      .length,
    1,
  );
  assert.equal(
    findUnsafeIdStorage(
      "localStorage.setItem('k', JSON.stringify({ message_id: msg.id, total: 3 }));",
    ).length,
    1,
  );
  // ...but String(...)-wrapping the id makes it safe.
  assert.equal(
    findUnsafeIdStorage(
      "localStorage.setItem('k', JSON.stringify({ id: String(user.id), channel_id: String(c.id) }));",
    ).length,
    0,
  );
  assert.equal(findUnsafeIdStorage("localStorage.setItem('k', 'static-value');").length, 0);
  // The guarded helper and direct assignment are write paths too.
  assert.equal(
    findUnsafeIdStorage(
      "safeStorageSet(sessionStorage, 'plexichat-last-channel-id', settings.last_channel_id);",
    ).length,
    1,
  );
  assert.equal(
    findUnsafeIdStorage(
      "safeStorageSet(sessionStorage, 'k', String(settings.last_channel_id));",
    ).length,
    0,
  );
  assert.equal(
    findUnsafeIdStorage('sessionStorage.idCache = message.id;').length,
    1,
  );
  assert.equal(findUnsafeIdStorage("localStorage['k'] = user_id;").length, 1);
  assert.equal(
    findUnsafeIdStorage('sessionStorage.foo = \'static-value\';').length,
    0,
  );
  // An assignment comparison must not be mistaken for a write.
  assert.equal(
    findUnsafeIdStorage('if (localStorage.foo === bar.id) { go(); }').length,
    0,
  );
});

test('no client storage write persists a raw (un-stringified) id', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findUnsafeIdStorage(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line}  ${hit.key} -> ${hit.value}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
