import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A `data-*-id` attribute written from a JS `Number` cannot survive a 64-bit
// snowflake: values above 2**53 round and the marker then identifies the wrong
// entity, so a later `[data-user-id="..."]` lookup matches nothing. Writing the
// raw expression is fine when it is already a string (the normal case, since
// ids arrive from the API as decimal strings), so this guards the one lossy
// step: coercing the id through `Number` / `parseInt` / `parseFloat` before it
// reaches the attribute. It complements the dataset-read ratchet, which covers
// the same mistake on the way back out.

const SRC_ROOT = fileURLToPath(new URL('../../src/js', import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const COERCION = /(?:Number|parseInt|parseFloat)\s*\(/;

function isIdName(name) {
  return name === 'id' || /_id$/.test(name) || /Id$/.test(name) || /ID$/.test(name);
}

function expressionsIn(value) {
  const out = [];
  const re = /\$\{([^}]*)\}/g;
  let match;
  while ((match = re.exec(value))) out.push(match[1].trim());
  return out;
}

function findUnsafeWrites(src, file = '<inline>') {
  const hits = [];
  src.split('\n').forEach((rawLine, index) => {
    if (rawLine.trimStart().startsWith('//')) return;

    // Template-literal attribute: data-*-id="${...}" (not data-valid).
    const attr = /data-(?:[a-z0-9]+-)*ids?\s*=\s*"([^"]*)"/g;
    let match;
    while ((match = attr.exec(rawLine))) {
      for (const expr of expressionsIn(match[1])) {
        if (COERCION.test(expr)) {
          hits.push({ file, line: index + 1, kind: 'attribute', expr });
        }
      }
    }

    // setAttribute('data-*-id', expr)
    const setter =
      /setAttribute\(\s*['"](data-(?:[a-z0-9]+-)*ids?)['"]\s*,\s*([^)]*)\)/g;
    while ((match = setter.exec(rawLine))) {
      if (COERCION.test(match[2])) {
        hits.push({
          file,
          line: index + 1,
          kind: 'setAttribute',
          expr: match[2].trim(),
        });
      }
    }

    // dataset.<idName> = expr
    const dataset =
      /dataset(?:\.([A-Za-z_$][\w$]*)|\[\s*['"]([^'"]+)['"]\s*\])\s*=\s*([^;]*)/g;
    while ((match = dataset.exec(rawLine))) {
      const name = match[1] || match[2];
      if (isIdName(name) && COERCION.test(match[3])) {
        hits.push({
          file,
          line: index + 1,
          kind: 'dataset write',
          expr: (match[3] || '').trim(),
        });
      }
    }
  });
  return hits;
}

test('writer matcher flags numeric coercion of data-* id values', () => {
  assert.equal(
    findUnsafeWrites('html += `<div data-message-id="${Number(msg.id)}"></div>`;')
      .length,
    1,
  );
  assert.equal(
    findUnsafeWrites(
      'html += `<div data-message-id="${parseInt(msg.id, 10)}"></div>`;',
    ).length,
    1,
  );
  assert.equal(
    findUnsafeWrites(
      'html += `<div data-user-id="${escapeAttribute(user.id)}"></div>`;',
    ).length,
    0,
  );
  // A raw but already-string id is safe (the API delivers decimal strings).
  assert.equal(
    findUnsafeWrites('html += `<div data-message-id="${msg.id}"></div>`;').length,
    0,
  );
  // Not an id attribute / not a coercion.
  assert.equal(
    findUnsafeWrites('html += `<div data-note-number="${Number(n.value)}"></div>`;')
      .length,
    0,
  );
  assert.equal(
    findUnsafeWrites("el.setAttribute('data-block-id', Number(block.id));").length,
    1,
  );
  assert.equal(findUnsafeWrites('el.dataset.messageId = Number(msg.id);').length, 1);
  assert.equal(
    findUnsafeWrites('el.dataset.messageId = String(msg.id);').length,
    0,
  );
  // A non-id dataset slot being coerced is allowed.
  assert.equal(findUnsafeWrites('el.dataset.count = Number(total);').length, 0);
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

test('no data-* id attribute is written from a numeric coercion', () => {
  const offenders = [];
  for (const file of listJsFiles(SRC_ROOT)) {
    const rel = path.relative(PROJECT_ROOT, file);
    for (const hit of findUnsafeWrites(fs.readFileSync(file, 'utf8'), rel)) {
      offenders.push(`${hit.file}:${hit.line}  [${hit.kind}] ${hit.expr}`);
    }
  }
  assert.deepEqual(offenders, [], '\n' + offenders.join('\n'));
});
