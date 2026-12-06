import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Every relative module path written inside a JSDoc type annotation must
 * resolve.
 *
 * Six annotations in `friends/` pointed one directory too high, at a
 * `src/js/types.js` that has never existed, so `Relationship` and
 * `PersonalNote` degraded to `any` in editors and any future `checkJs` run
 * would have failed on them. Nothing caught it because a broken path in a
 * comment is not a runtime error: this test is the thing that catches it.
 */

const jsRoot = fileURLToPath(new URL('../../src/js', import.meta.url));

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return jsFiles(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

/** Relative specifiers written as `import('...')` inside JSDoc comments. */
function jsdocTypeImports(source) {
  const found = [];
  for (const comment of source.matchAll(/\/\*\*[\s\S]*?\*\//g)) {
    for (const ref of comment[0].matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
      found.push({ specifier: ref[1], symbol: ref[2] });
    }
  }
  return found;
}

function resolveRelative(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const candidate of specifier.endsWith('.js') ? [base] : [`${base}.js`, path.join(base, 'index.js')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function defines(source, symbol) {
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    `@typedef\\s+\\{[^}]*\\}\\s+${escaped}\\b`,
    `@typedef\\s+${escaped}\\b`,
    `\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function|class|const|let|var)\\s+${escaped}\\b`,
    `\\bexport\\s*\\{[^}]*\\b${escaped}\\b`,
    `\\b(?:function|const|let|var|class)\\s+${escaped}\\b`,
    `@property\\s+\\{[^}]*\\}\\s+${escaped}\\b`,
  ];
  return patterns.some((pattern) => new RegExp(pattern).test(source));
}

test('JSDoc type imports resolve to a file that defines the type', () => {
  const broken = [];
  let checked = 0;

  for (const file of jsFiles(jsRoot)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const { specifier, symbol } of jsdocTypeImports(source)) {
      if (!specifier.startsWith('.')) continue; // bare specifiers are packages
      checked += 1;
      const target = resolveRelative(file, specifier);
      const where = `${path.relative(jsRoot, file)}: import('${specifier}').${symbol}`;
      if (!target) {
        broken.push(`${where} -> no such file`);
      } else if (!defines(fs.readFileSync(target, 'utf8'), symbol)) {
        broken.push(`${where} -> ${path.relative(jsRoot, target)} does not define it`);
      }
    }
  }

  assert.ok(checked > 0, 'found no JSDoc type imports to check - the scanner is looking in the wrong place');
  assert.deepEqual(broken, [], `broken JSDoc type imports:\n${broken.join('\n')}`);
});
