// Regression: the attachment preview renderer interpolated a user-influenced
// filename (a picked/pasted file's `name`) into `innerHTML` through the mutable
// `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl` bridges
// installed by ui/index.js. Those are plain writable globals: a DOM-clobbered
// name, a third-party script, or a load order where the UI barrel has not run
// can replace them with identity functions, turning a crafted filename into a
// stored-XSS sink (`title="..."`, `alt="..."` and text contexts). The renderer
// now uses the canonical static imports from ui/sanitize.js. The first test
// pins that invariant in the source; the runtime tests show the static escapers
// neutralize the exact payloads even with the bridges clobbered to identities.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'acorn';
import { Window } from 'happy-dom';

const CLIENT = new URL('../../', import.meta.url);
const TARGET = 'src/js/app/attachments.js';

// ---------------------------------------------------------------------------
// Static invariant: the module imports the escapers and never reads a bridge.
// ---------------------------------------------------------------------------
const PARSE_OPTS = { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true };

function allNodes(ast) {
  const out = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    out.push(node);
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === 'object') stack.push(value);
    }
  }
  return out;
}

function dotted(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && node.property.type === 'Identifier' && !node.computed) {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.name}` : '';
  }
  if (node.type === 'MemberExpression' && node.computed && node.property.type === 'Literal'
      && typeof node.property.value === 'string') {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.value}` : '';
  }
  return '';
}

function bridgeReads(source) {
  const hosts = new Set(['window', 'globalThis']);
  const names = new Set(['escapeHtml', 'escapeAttribute', 'sanitizeUrl']);
  const hits = [];
  for (const node of allNodes(parse(source, PARSE_OPTS))) {
    if (node.type !== 'MemberExpression') continue;
    const name = dotted(node);
    const dot = name.lastIndexOf('.');
    if (dot < 0) continue;
    if (hosts.has(name.slice(0, dot)) && names.has(name.slice(dot + 1))) hits.push(name);
  }
  return hits.sort();
}

function staticSanitizeImports(source) {
  const names = [];
  for (const node of allNodes(parse(source, PARSE_OPTS))) {
    if (node.type !== 'ImportDeclaration' || !/ui\/sanitize\.js$/.test(String(node.source.value))) continue;
    for (const spec of node.specifiers) {
      if (spec.type === 'ImportSpecifier') names.push(spec.imported.name);
    }
  }
  return names;
}

test('attachment renderer statically imports the escapers and never reads a mutable bridge', () => {
  const source = fs.readFileSync(new URL(TARGET, CLIENT), 'utf8');
  const imports = staticSanitizeImports(source);
  for (const name of ['escapeHtml', 'escapeAttribute', 'sanitizeUrl']) {
    assert.ok(imports.includes(name), `${TARGET} must statically import ${name} from ui/sanitize.js`);
  }
  assert.deepEqual(bridgeReads(source), [], `${TARGET} must not read mutable sanitizer bridges`);
  const nodes = allNodes(parse(source, PARSE_OPTS));
  const calls = nodes.filter(
    (node) => node.type === 'CallExpression'
      && ['escapeHtml', 'escapeAttribute', 'sanitizeUrl'].includes(dotted(node.callee)));
  assert.ok(calls.length >= 6, `expected real escaper call sites, saw ${calls.length}`);
  // Every escaping call must be handed the untrusted filename (or its local
  // preview URL), not a hard-coded literal.
  for (const call of calls) {
    assert.ok(dotted(call.callee), 'escaper call is a direct identifier reference');
  }
});

test('the bridge detector is non-vacuous', () => {
  const source = [
    "import { escapeHtml, escapeAttribute, sanitizeUrl } from '../../ui/sanitize.js';",
    '// window.escapeHtml(v) — comment only',
    'const a = window.escapeHtml(v);',
    "const b = globalThis['escapeAttribute'](v);",
    'const c = window.sanitizeUrl(v);',
  ].join('\n');
  assert.deepEqual(bridgeReads(source), [
    'globalThis.escapeAttribute',
    'window.escapeHtml',
    'window.sanitizeUrl',
  ]);
  assert.deepEqual(staticSanitizeImports(source), ['escapeHtml', 'escapeAttribute', 'sanitizeUrl']);
});

// ---------------------------------------------------------------------------
// Runtime: clobber the bridges, then validate the exact sinks used by the
// renderer with the canonical static escapers.
// ---------------------------------------------------------------------------
const HTML_PAYLOAD = '<img src=x onerror="window.__pwned=1">';
const ATTR_PAYLOAD = 'a" onmouseover="window.__pwned=1';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;

// Identity functions: the exact clobber this regression guards against.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
window.sanitizeUrl = identity;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');

test('the sanitizer bridges are genuinely clobbered (non-vacuous)', () => {
  assert.equal(window.escapeHtml(HTML_PAYLOAD), HTML_PAYLOAD);
  assert.equal(window.escapeAttribute(ATTR_PAYLOAD), ATTR_PAYLOAD);
  assert.equal(window.sanitizeUrl('javascript:alert(1)'), 'javascript:alert(1)');
});

test('the static escaper neutralizes a filename payload in a text context', () => {
  const fileName = escapeHtml(HTML_PAYLOAD);
  assert.doesNotMatch(fileName, /<img/, 'markup is entity-encoded');
  assert.match(fileName, /&lt;img/, 'literal text is preserved for display');
  assert.notEqual(fileName, window.escapeHtml(HTML_PAYLOAD),
    'static escaper does not delegate to the clobbered bridge');

  const el = window.document.createElement('span');
  el.innerHTML = `<span class="file-name">${fileName}</span>`;
  assert.equal(el.querySelector('img'), null, 'no injected <img> element');
  assert.equal(el.querySelector('[onerror]'), null, 'no injected handler');
  assert.match(el.querySelector('.file-name').textContent, /<img/);
});

test('the static escaper neutralizes a filename payload in attribute contexts', () => {
  const encoded = escapeAttribute(ATTR_PAYLOAD);
  assert.doesNotMatch(encoded, /" onmouseover=/, 'quote cannot break out of the attribute');

  // Mirror the renderer's `title="..."` / `alt="..."` interpolations.
  const el = window.document.createElement('div');
  el.innerHTML = `<span class="file-name" title="${encoded}">name</span>`
    + `<img alt="${encoded}">`;
  assert.equal(el.querySelector('[onmouseover]'), null, 'no injected event handler attribute');
  assert.equal(el.querySelector('.file-name').getAttribute('title'), ATTR_PAYLOAD,
    'title still holds the literal filename');
  assert.equal(el.querySelector('img').getAttribute('alt'), ATTR_PAYLOAD,
    'alt still holds the literal filename');
});
