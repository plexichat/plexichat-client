import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Snowflake IDs exceed Number.MAX_SAFE_INTEGER, so passing one through
// Number()/parseInt()/parseFloat() silently rounds it onto a different
// entity. The Stash upload/save paths and the Sum share dialog used to do
// exactly that with collection_id / subject_id. This ratchet scans the whole
// client and fails if any id-named value is fed to a numeric coercion again.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Id-ish tokens that must never be numerified. `getElementById` is stripped
// before matching so DOM lookups don't count as id values.
const ID_TOKEN = /(?:^|[^\w$])(id|snowflake|snowflake_id|[a-z][a-zA-Z]*_id|[a-zA-Z]+Id|[a-z][a-zA-Z]*ID)(?:[^\w$]|$)/;

// (file, line) pairs allowed to coerce an id-named value, with a reason.
// Empty today — add an entry only for a genuinely non-snowflake numeric field.
const ALLOWLIST = new Map();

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

export function findIdCoercions(src, file = '<inline>') {
  const hits = [];
  // The lookbehind keeps `safeUserIdNumber(...)` (a name, not a coercion)
  // from matching on its tail.
  const call = /(?<![\w$])(Number|parseInt|parseFloat)\(/g;
  let match;
  while ((match = call.exec(src))) {
    const openIndex = match.index + match[0].length - 1;
    const arg = balancedArg(src, openIndex)
      .replace(/getElementById/g, '')
      .replace(/ElementById/g, '');
    if (!ID_TOKEN.test(arg)) continue;
    const line = src.slice(0, match.index).split('\n').length;
    hits.push({ file, line, call: match[1], arg: arg.trim().slice(0, 80) });
  }
  return hits;
}

test('matcher flags id coercions but ignores DOM helpers', () => {
  assert.equal(findIdCoercions('const n = Number(user.id);').length, 1);
  assert.equal(findIdCoercions('const n = Number.parseInt(rawId, 10);').length, 1);
  assert.equal(findIdCoercions('const n = Number(obj.collection_id);').length, 1);
  assert.equal(findIdCoercions('const el = document.getElementById("x");').length, 0);
  assert.equal(
    findIdCoercions('const v = parseInt(document.getElementById("rows").value, 10);').length,
    0,
  );
});

test('no client JS coerces an id-named value through Number()/parseInt()/parseFloat()', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findIdCoercions(fs.readFileSync(file, 'utf8'), rel)) {
      if (ALLOWLIST.has(hit.file + ':' + hit.line)) continue;
      offenders.push(`${hit.file}:${hit.line}  ${hit.call}(${hit.arg})`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
