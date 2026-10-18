import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A snowflake id is only exact as a string. Whatever path copies one to the
// clipboard must normalize it with String(...) first: a value that is already
// a rounded JS Number is otherwise copied rounded, so the user pastes an id
// that addresses a different entity. Two write paths are covered — the
// `navigator.clipboard.writeText(value)` primitive and the shared
// `copyToClipboard(value, message)` helper.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const ID_EXPR =
  '(?:[a-zA-Z_$][\\w$.]*\\.(?:id|[a-z][a-zA-Z]*_id)|[a-z][a-zA-Z_]*_id|snowflake_id)';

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
  // A String(...) normalization is the only safe direct form.
  if (/^String\s*\(/.test(value)) return false;
  return true;
}

export function findUnsafeClipboardIdCopy(src, file = '<inline>') {
  const hits = [];
  const add = (index, value) => {
    const line = src.slice(0, index).split('\n').length;
    hits.push({ file, line, value });
  };

  // navigator.clipboard.writeText(value) — the raw primitive.
  let match;
  const writeText = /clipboard\.writeText\s*\(/g;
  while ((match = writeText.exec(src))) {
    const openIndex = match.index + match[0].length - 1;
    const args = splitArgs(balancedArg(src, openIndex));
    if (!args.length) continue;
    const value = args[0].trim();
    if (isUnsafeIdValue(value)) add(match.index, value);
  }

  // copyToClipboard(value, message) — the shared helper's first argument.
  const helper = /(?:^|[^\w$])copyToClipboard\s*\(/g;
  while ((match = helper.exec(src))) {
    const openIndex = match.index + match[0].length - 1;
    const args = splitArgs(balancedArg(src, openIndex));
    if (!args.length) continue;
    const value = args[0].trim();
    if (isUnsafeIdValue(value)) add(match.index, value);
  }

  return hits;
}

test('matcher flags a raw id copy but accepts a String-wrapped id', () => {
  assert.equal(
    findUnsafeClipboardIdCopy('navigator.clipboard.writeText(currentUser.id);').length,
    1,
  );
  assert.equal(
    findUnsafeClipboardIdCopy('navigator.clipboard.writeText(String(currentUser.id));')
      .length,
    0,
  );
  assert.equal(
    findUnsafeClipboardIdCopy("window.copyToClipboard(message.id, 'Copied');").length,
    1,
  );
  assert.equal(
    findUnsafeClipboardIdCopy("window.copyToClipboard(String(message.id), 'Copied');")
      .length,
    0,
  );
  // Non-id values are not clipboard id-copy hazards.
  assert.equal(
    findUnsafeClipboardIdCopy("window.copyToClipboard(message.content || '', 'Copied');")
      .length,
    0,
  );
  assert.equal(
    findUnsafeClipboardIdCopy("navigator.clipboard.writeText(tokenInput.value);").length,
    0,
  );
});

test('no client clipboard write copies an un-stringified id', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findUnsafeClipboardIdCopy(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line}  -> ${hit.value}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
