import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// localStorage/sessionStorage serialize through JSON (strings stay strings),
// but a value that is already a rounded JS Number is stored rounded and comes
// back wrong forever. Every id-valued value written to storage must therefore
// be normalized with String(...) (or JSON.stringify for a collection of ids).
// All three write paths are covered for both storage areas: `.setItem(...)`,
// the `safeStorageSet(area, key, value)` helper, and direct assignment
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

function isUnsafeIdValue(value) {
  if (!ID_RE.test(value)) return false;
  // A String(...) normalization or a JSON.stringify(...) collection is safe.
  if (/^String\s*\(/.test(value) || /^JSON\.stringify\s*\(/.test(value)) return false;
  return true;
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
