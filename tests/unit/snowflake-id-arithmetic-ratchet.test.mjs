import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Snowflake ids are decimal strings on the wire. Two uses silently destroy
// them:
//   * numeric arithmetic on an id — most often a `.sort((a, b) => a.id - b.id)`
//     comparator, where the subtraction coerces both sides through Number and
//     the ordering breaks once the ids exceed 2**53; and
//   * passing an id to a *positional* array/string method (`.slice`, `.at`,
//     `.charAt`, `.splice`, ...), treating it as an index into a sequence.
// Ids may be compared (`===` / `String(...)`), used as object/map keys, or
// concatenated into strings — those are all lossless.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const ID_EXPR = '(?:[a-zA-Z_$][\\w$.]*\\.(?:id|[a-z][a-zA-Z]*_id)|[a-z][a-zA-Z_]*_id|snowflake_id)';
const ID_ARITH_LEFT = new RegExp(`${ID_EXPR}\\s*[-*/%]\\s*[^\\s=)]`);
const ID_ARITH_RIGHT = new RegExp(`[^\\s=(\\[{,]\\s*[-*/%]\\s*${ID_EXPR}`);
const ID_POSITIONAL = new RegExp(
  `\\.(?:slice|splice|substring|substr|charAt|codePointAt|at|padStart|padEnd|repeat)\\s*\\(\\s*${ID_EXPR}\\s*[,)]`,
);

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

function stripCode(line) {
  return line
    .replace(/\/\/.*$/, '')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``');
}

export function findIdArithmetic(src, file = '<inline>') {
  const hits = [];
  // Strip block comments up front so `*`/`-` inside them do not match.
  const withoutBlocks = src.replace(/\/\*[\s\S]*?\*\//g, '');
  withoutBlocks.split('\n').forEach((rawLine, index) => {
    const line = stripCode(rawLine);
    const kinds = [];
    if (ID_ARITH_LEFT.test(line) || ID_ARITH_RIGHT.test(line)) kinds.push('id-arithmetic');
    if (ID_POSITIONAL.test(line)) kinds.push('id-as-position');
    if (kinds.length) hits.push({ file, line: index + 1, kinds, text: rawLine.trim() });
  });
  return hits;
}

test('matcher flags id arithmetic and positional use but not comparisons', () => {
  assert.deepEqual(findIdArithmetic('notes.sort((a, b) => a.id - b.id);')[0].kinds, [
    'id-arithmetic',
  ]);
  assert.equal(findIdArithmetic('const n = account_id * 2;').length, 1);
  assert.equal(findIdArithmetic('const rest = name.slice(user_id);').length, 1);
  assert.equal(findIdArithmetic('if (a.id === b.id) {}').length, 0);
  assert.equal(findIdArithmetic('map[msg.id] = 1;').length, 0);
  assert.equal(
    findIdArithmetic('notes.sort((a, b) => a.created_at - b.created_at);').length,
    0,
  );
  assert.equal(findIdArithmetic('const s = "row-" + id;').length, 0);
  assert.equal(findIdArithmetic('const i = list.indexOf(item_id);').length, 0);
});

test('no client JS does numeric arithmetic on a snowflake id', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findIdArithmetic(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line} [${hit.kinds.join(', ')}] ${hit.text}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
