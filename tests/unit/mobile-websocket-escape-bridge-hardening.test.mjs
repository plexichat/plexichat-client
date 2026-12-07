/**
 * Regression: two remaining innerHTML sinks read the plain, writable
 * `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl`
 * bridges installed by ui/index.js. Any page script, DOM-clobbering gadget or
 * load-order race can replace those globals with identity functions, turning
 * the sinks into stored-XSS vectors:
 *
 *  - mobile.js renderMobileServersGrid() interpolated a server-controlled
 *    `name` into `title="${name}"` and into element text. A quote in the name
 *    broke out of the attribute and injected event handlers/markup.
 *  - websocket.js handleSecurityLogout() interpolated the gateway-supplied
 *    `data.message` into an innerHTML modal; showCertificateWarning() fed a
 *    server URL into a `href="${docsUrl}"` through `window.sanitizeUrl`.
 *
 * Both modules now use the statically imported helpers from ui/sanitize.js.
 * These checks pin that (AST) and render with the bridges clobbered to identity
 * functions (behavioural) so a future regression cannot slip through.
 */
import assert from 'node:assert/strict';
import { parse } from 'acorn';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { register } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, '..', '..');
const OPTS = { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, locations: true };

function allNodes(ast) {
  const out = [], stack = [ast];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== 'object') continue;
    out.push(n);
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) stack.push(...v);
      else if (v && typeof v === 'object') stack.push(v);
    }
  }
  return out;
}

function dotted(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression') {
    let prop;
    if (node.computed) {
      if (node.property.type !== 'Literal' || typeof node.property.value !== 'string') return '';
      prop = node.property.value;
    } else if (node.property.type === 'Identifier') {
      prop = node.property.name;
    } else {
      return '';
    }
    const base = dotted(node.object);
    return base ? `${base}.${prop}` : prop;
  }
  return '';
}

const BRIDGES = new Set([
  'window.escapeHtml', 'window.escapeAttribute', 'window.sanitizeUrl',
  'window.escapeCssSelector', 'globalThis.escapeHtml',
  'globalThis.escapeAttribute', 'globalThis.sanitizeUrl',
]);

/** Every expression that reads a mutable escape bridge. */
function bridgeReads(source) {
  const hits = [];
  for (const node of allNodes(parse(source, OPTS))) {
    if (node.type !== 'MemberExpression') continue;
    const name = dotted(node);
    if (BRIDGES.has(name)) hits.push({ line: node.loc.start.line, name });
  }
  return hits.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}

/** Static named imports whose module path ends in sanitize.js. */
function sanitizeImports(source) {
  const names = new Set();
  for (const node of allNodes(parse(source, OPTS))) {
    if (node.type !== 'ImportDeclaration') continue;
    if (!/(?:^|\/)sanitize\.js$/.test(String(node.source.value || ''))) continue;
    for (const spec of node.specifiers) {
      if (spec.type === 'ImportSpecifier') names.add(spec.imported.name);
    }
  }
  return names;
}

const MOBILE = resolve(CLIENT, 'src/js/mobile.js');
const MOBILE_MARKUP = resolve(CLIENT, 'src/js/ui/mobile-server-markup.js');
const WEBSOCKET = resolve(CLIENT, 'src/js/websocket.js');

test('mobile and websocket sinks use static sanitize.js imports, never the mutable bridge', () => {
  const cases = [
    // mobile.js delegates the server-grid innerHTML sink to this helper, so
    // the static escapers are pinned there rather than on mobile.js itself.
    { file: MOBILE_MARKUP, need: ['escapeHtml', 'escapeAttribute'] },
    { file: WEBSOCKET, need: ['escapeHtml', 'sanitizeUrl'] },
  ];
  const offenders = [];
  for (const { file, need } of cases) {
    const src = readFileSync(file, 'utf8');
    const imported = sanitizeImports(src);
    for (const name of need) {
      if (!imported.has(name)) offenders.push(`${file}: missing static import of ${name}`);
    }
    for (const hit of bridgeReads(src)) {
      offenders.push(`${file}:${hit.line} mutable bridge read ${hit.name}`);
    }
  }
  assert.deepEqual(offenders, [], `escape-bridge regressions:\n${offenders.join('\n')}`);

  // mobile.js must keep routing the grid through the hardened markup helper.
  const mobileSrc = readFileSync(MOBILE, 'utf8');
  assert.ok(mobileSrc.includes('buildMobileServerGridMarkup')
    && mobileSrc.includes('mobile-server-markup.js'),
    'mobile.js must statically use the hardened grid markup helper');

  // Self-test: the detector must actually flag the old shape.
  const bad = 'x.innerHTML = window.escapeHtml(v) + window["sanitizeUrl"](u);';
  assert.deepEqual(bridgeReads(bad).map((h) => h.name),
    ['window.escapeHtml', 'window.sanitizeUrl']);
});

// ---- behavioural tests with the bridges clobbered -------------------------

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.getComputedStyle = window.getComputedStyle.bind(window);

// Clobber the bridges to identity functions, simulating a hostile page script.
// The modules under test must not consult them at all.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
window.sanitizeUrl = identity;
window.escapeCssSelector = identity;

const NAME_PWN = '" onmouseover="window.__pwned=1"><img src=x onerror="window.__pwned=2';

test('mobile server grid cannot break out of title="" with a clobbered bridge', async () => {
  await import('../../src/js/mobile.js');
  const AppState = {
    servers: [
      { id: 'srv-1', name: NAME_PWN },
      { id: '"><img src=y onerror=window.__pwned=3>', name: 'Second' },
    ],
  };
  globalThis.AppState = AppState;
  window.AppState = AppState;

  const grid = document.createElement('div');
  grid.id = 'mobile-servers-grid';
  document.body.appendChild(grid);
  try {
    window.MobileManager.renderMobileServersGrid();
    const html = String(grid.innerHTML);

    assert.equal(grid.querySelectorAll('img').length, 0, 'no <img> may be injected from server names/ids');
    assert.equal(grid.querySelector('[onmouseover]'), null, 'no onmouseover attribute breakout');
    assert.equal(grid.querySelector('[onerror]'), null, 'no onerror attribute breakout');
    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    // The quote is entity-encoded in the markup (static escapeHtml/escapeAttribute).
    assert.match(html, /&quot;/, 'quotes must be entity-encoded in the rendered markup');
    // Values survive as literal text/attribute data, not live markup.
    assert.equal(grid.querySelector('.mobile-server-name').textContent, NAME_PWN);
    assert.equal(grid.querySelector('[data-server-id]').getAttribute('title'), NAME_PWN);
  } finally {
    grid.remove();
  }
});

test('security-logout modal escapes a gateway message with a clobbered bridge', async () => {
  await import('../../src/js/websocket.js');
  const WebSocketManager = window.WebSocketManager;
  const originalDisconnect = WebSocketManager.disconnect;
  WebSocketManager.disconnect = () => {};
  globalThis.PlexiAPI = { baseUrl: 'https://plexichat.example/api/v1' };
  window.PlexiAPI = globalThis.PlexiAPI;
  document.getElementById('security-logout-modal')?.remove();

  const MSG_PWN = '<img src=x onerror="window.__pwned=4">';
  try {
    WebSocketManager.handleSecurityLogout({ message: MSG_PWN });
    const modal = document.getElementById('security-logout-modal');
    assert.ok(modal, 'security logout modal rendered');
    assert.equal(modal.querySelectorAll('img').length, 0, 'gateway message must be escaped, not live markup');
    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    assert.match(modal.querySelector('.modal-body p').textContent, /<img/, 'message survives as literal text');
  } finally {
    WebSocketManager.disconnect = originalDisconnect;
    document.getElementById('security-logout-modal')?.remove();
  }
});

test('certificate-warning modal refuses a javascript: docs URL with a clobbered bridge', async () => {
  await import('../../src/js/websocket.js');
  const WebSocketManager = window.WebSocketManager;
  document.getElementById('cert-warning-modal')?.remove();
  try {
    WebSocketManager.showCertificateWarning('javascript:alert(1)//');
    const modal = document.getElementById('cert-warning-modal');
    assert.ok(modal, 'certificate warning modal rendered');
    assert.equal(modal.querySelector('a[href^="javascript:"]'), null,
      'javascript: docs URL must not become a live link');
  } finally {
    document.getElementById('cert-warning-modal')?.remove();
  }
});
