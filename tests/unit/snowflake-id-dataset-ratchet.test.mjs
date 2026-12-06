import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A DOM `data-*` attribute / `dataset` entry is always stored as a string, so
// reading an id keeps the exact decimal digits. The precision is lost only if
// the caller then coerces that string through a JS `Number` (or compares it
// loosely, which coerces through `Number`): a 64-bit snowflake rounds past
// 2**53 and the element no longer identifies the right entity. This guards
// both mistakes at the read site.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function isIdProp(name) {
  return name === 'id' || /_id$/.test(name) || /Id$/.test(name) || /ID$/.test(name);
}

function isDataIdAttr(name) {
  // `data-user-id`, `data-block-id`, `data-message-ids`, ... — not `data-valid`.
  return /^data-(?:[a-z0-9]+-)*ids?$/.test(name);
}

const COERCION = /(?:Number|parseInt|parseFloat)\s*\(/;
// Loose equality only: `==`/`!=` (not `===`/`!==`).
const LOOSE_EQ = /(?<![=!])==(?!=)|(?<!!)!=(?!=)/;

function datasetIdReads(line) {
  const reads = [];
  let match;
  const dot = /dataset\.([A-Za-z0-9_]+)/g;
  while ((match = dot.exec(line))) {
    if (isIdProp(match[1])) reads.push(match[1]);
  }
  const bracket = /dataset\[\s*['"]([^'"]+)['"]\s*\]/g;
  while ((match = bracket.exec(line))) {
    if (isIdProp(match[1])) reads.push(match[1]);
  }
  const attr = /getAttribute\(\s*['"](data-[a-z0-9-]+)['"]\s*\)/g;
  while ((match = attr.exec(line))) {
    if (isDataIdAttr(match[1])) reads.push(match[1]);
  }
  return reads;
}

function findUnsafeDatasetIds(src, file = '<inline>') {
  const hits = [];
  src.split('\n').forEach((rawLine, index) => {
    if (rawLine.trimStart().startsWith('//')) return;
    const reads = datasetIdReads(rawLine);
    if (!reads.length) return;
    if (COERCION.test(rawLine)) {
      hits.push({
        file,
        line: index + 1,
        kind: 'numeric coercion',
        prop: reads[0],
        text: rawLine.trim(),
      });
    }
    if (LOOSE_EQ.test(rawLine)) {
      hits.push({
        file,
        line: index + 1,
        kind: 'loose equality',
        prop: reads[0],
        text: rawLine.trim(),
      });
    }
  });
  return hits;
}

test('matcher flags coercion/loose equality on dataset ids', () => {
  assert.equal(
    findUnsafeDatasetIds('const id = Number(el.dataset.userId);').length,
    1,
  );
  assert.equal(
    findUnsafeDatasetIds('const id = parseInt(row.dataset.channelId, 10);').length,
    1,
  );
  assert.equal(
    findUnsafeDatasetIds('el.dataset.userId == otherId;').length,
    1,
  );
  // Safe forms
  assert.equal(findUnsafeDatasetIds('el.dataset.userId === otherId;').length, 0);
  assert.equal(findUnsafeDatasetIds('el.dataset.userId = String(id);').length, 0);
  assert.equal(
    findUnsafeDatasetIds('el.classList.toggle("on", el.dataset.channelId === id);')
      .length,
    0,
  );
  // Not an id: `valid` / `note-number` must not be treated as one.
  assert.equal(findUnsafeDatasetIds('Number(el.dataset.valid);').length, 0);
  assert.equal(
    findUnsafeDatasetIds('parseInt(el.getAttribute("data-note-number"), 10);').length,
    0,
  );
  // data-* id attribute read
  assert.equal(
    findUnsafeDatasetIds('Number(el.getAttribute("data-block-id"));').length,
    1,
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

test('no DOM dataset/data-* id is numerically coerced or loosely compared', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findUnsafeDatasetIds(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line}  [${hit.kind}] ${hit.text}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
