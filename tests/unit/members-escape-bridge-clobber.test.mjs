/**
 * Regression for escape-bridge clobbering in members.js.
 *
 * `ui/index.js` publishes `window.escapeHtml`, `window.escapeAttribute` and a
 * bare global `sanitizeCssColor` as plain writable bridges for legacy scripts.
 * members.js used to render server-controlled role names/ids, badge icons,
 * display names, tier names and CSS colours through those bridges. A page
 * script, a DOM-clobbering gadget or a load-order race can replace them with
 * identity functions, turning every one of those `innerHTML` sinks into stored
 * XSS / CSS injection. Other renderers were moved onto static escapers
 * (see SEC400/SEC600 invariants); members.js was left behind.
 *
 * This file pins both halves of the fix:
 *  1. an AST invariant that members.js imports the escapers from ui/sanitize.js
 *     and never reads a clobberable `window.*` / `globalThis.*` bridge, and
 *  2. a runtime test that clobbers all three bridges to identities and asserts
 *     hostile server fields still render inert (including the tier tooltip).
 */

import assert from 'node:assert/strict';
import { parse } from 'acorn';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Window } from 'happy-dom';

const MEMBERS = new URL('../../src/js/members.js', import.meta.url);
const SOURCE = readFileSync(MEMBERS, 'utf8');

// ── AST invariant (mirrors the SEC400 escape-bridge detector) ───────────────
const OPTS = {
  ecmaVersion: 'latest',
  sourceType: 'module',
  allowHashBang: true,
  locations: true,
};
const BRIDGES = new Set(['escapeHtml', 'escapeAttribute', 'sanitizeCssColor']);
const BRIDGE_HOSTS = new Set(['window', 'globalThis']);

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
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'MemberExpression' && node.property.type === 'Identifier'
      && !node.computed) {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.name}` : node.property.name;
  }
  if (node.type === 'MemberExpression' && node.computed
      && node.property.type === 'Literal'
      && typeof node.property.value === 'string') {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.value}` : node.property.value;
  }
  return '';
}

/** Every read of a clobberable bridge as `{ line, name }` (comments don't count). */
export function findBridgeReads(source) {
  const ast = parse(source, OPTS);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== 'MemberExpression') continue;
    const name = dotted(node);
    const dot = name.lastIndexOf('.');
    if (dot < 0) continue;
    const host = name.slice(0, dot);
    const prop = name.slice(dot + 1);
    if (BRIDGE_HOSTS.has(host) && BRIDGES.has(prop)) {
      hits.push({ line: node.loc.start.line, name });
    }
  }
  return hits.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}

/** Names statically imported from a `.../sanitize.js` module. */
function staticSanitizeImports(source) {
  const ast = parse(source, OPTS);
  const names = new Set();
  for (const node of allNodes(ast)) {
    if (node.type !== 'ImportDeclaration') continue;
    const from = String(node.source.value || '');
    if (!/(?:^|\/)sanitize\.js$/.test(from)) continue;
    for (const spec of node.specifiers) {
      if (spec.type === 'ImportSpecifier' && spec.imported.type === 'Identifier') {
        names.add(spec.imported.name);
      }
    }
  }
  return names;
}

test('members.js uses static escapers and never reads a clobberable bridge', () => {
  const imported = staticSanitizeImports(SOURCE);
  for (const name of BRIDGES) {
    assert.ok(imported.has(name),
      `members.js must statically import ${name} from ui/sanitize.js`);
  }
  assert.deepEqual(findBridgeReads(SOURCE), [],
    'members.js must not read window.*/globalThis.* escape bridges');
});

test('self-test: the bridge detector is not an always-passing stub', () => {
  const bad = [
    "el.innerHTML = window.escapeHtml(hostile);",
    "el.innerHTML = globalThis.escapeAttribute(hostile);",
    "el.innerHTML = window['sanitizeCssColor'](hostile);",
    "// window.escapeHtml(hostile) in a comment is not a read",
  ].join('\n');
  assert.deepEqual(findBridgeReads(bad).map((h) => h.line), [1, 2, 3]);
  assert.deepEqual(findBridgeReads(bad).map((h) => h.name), [
    'window.escapeHtml', 'globalThis.escapeAttribute', 'window.sanitizeCssColor',
  ]);
  const good = [
    "import { escapeHtml, escapeAttribute, sanitizeCssColor } from './ui/sanitize.js';",
    'const s = escapeHtml(x) + escapeAttribute(y) + sanitizeCssColor(z);',
  ].join('\n');
  assert.deepEqual(findBridgeReads(good), []);
  assert.deepEqual([...staticSanitizeImports(good)].sort(),
    ['escapeAttribute', 'escapeHtml', 'sanitizeCssColor']);
});

// ── Runtime test: clobber the bridges and confirm the renders stay inert ────
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Identity functions: the exact clobber this regression guards against.
const identity = (value) => String(value ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
globalThis.sanitizeCssColor = identity;

window.renderAvatar = () => {};
window.showToast = () => {};

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';
const IMG = '<img src=x onerror="globalThis.__pwned=1">';
const NAME = 'evil" onmouseover="globalThis.__pwned=2';
const COLOR = 'red; background-image:url(javascript:globalThis.__pwned=3)';

globalThis.AppState = {
  currentUser: { id: ME, username: 'me' },
  relationships: [],
};

globalThis.PlexiAPI = {
  async getUser() {
    return {
      features: {
        tier: IMG,
        badges: [{ name: NAME, display_name: IMG, icon: IMG, color: COLOR }],
        tier_limits: { max_servers: 5 },
      },
    };
  },
  async getPresence() {
    return { status: 'online' };
  },
};

await import('../../src/js/members.js');

test('the bridges are genuinely clobbered (non-vacuous)', () => {
  assert.equal(window.escapeHtml, identity);
  assert.equal(window.escapeAttribute, identity);
  assert.equal(globalThis.sanitizeCssColor, identity);
});

test('members.js renders hostile badge/tier fields inert with clobbered bridges', async () => {
  document.body.innerHTML = `
      <div id="user-profile-modal">
          <div id="profile-avatar"></div>
          <div id="profile-presence-dot"></div>
          <div id="profile-username"></div>
          <div id="profile-user-id"></div>
          <div id="profile-status"></div>
          <div id="profile-created-at"></div>
          <div id="profile-badges"></div>
          <div id="profile-actions"></div>
      </div>
  `;

  await window.showMemberProfile({ user_id: OTHER, id: OTHER });

  const badgesEl = document.getElementById('profile-badges');
  const html = String(badgesEl.innerHTML);
  assert.equal(window.__pwned, undefined, 'no injected handler may run');
  assert.ok(badgesEl.querySelector('.profile-badge'), 'badge row rendered');
  assert.equal(badgesEl.querySelector('[onerror]'), null, 'no onerror attribute');
  assert.equal(badgesEl.querySelector('[onmouseover]'), null, 'attribute breakout blocked');
  assert.ok(!html.includes('<img'), 'hostile markup must not become an element');
  assert.ok(html.includes('&lt;img'), 'hostile markup must be entity-escaped');
  assert.ok(!html.includes('javascript:'), 'CSS colour injection blocked');
  assert.ok(html.includes('#6b7280'), 'hostile CSS colour falls back to the default');

  const badge = badgesEl.querySelector('.profile-badge');
  badge.dispatchEvent(new window.Event('mouseenter'));
  const tooltip = document.getElementById('tier-limits-tooltip');
  assert.ok(tooltip, 'tier tooltip rendered');
  const tipHtml = String(tooltip.innerHTML);
  assert.ok(!tipHtml.includes('<img'), 'hostile tier name must not become an element');
  assert.ok(tipHtml.includes('&lt;img'), 'hostile tier name must be entity-escaped');
  assert.equal(window.__pwned, undefined);
});
