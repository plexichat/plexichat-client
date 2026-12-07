/**
 * Regression: the whiteboard "feature unavailable" capability notice renders a
 * server-controlled message (`AppState.capabilities.artifacts_whiteboard.message`)
 * into innerHTML. It used to escape that value through the mutable
 * `window.escapeHtml` bridge published by ui/index.js. That bridge is a plain
 * writable global: a later page script, a DOM-clobbering gadget or a
 * load-order race can replace it with an identity function, turning the notice
 * into stored XSS. The local fallback was no better — it did not escape `'`.
 *
 * whiteboard.js now uses the statically imported canonical escaper. This test
 * installs the identity clobber BEFORE importing the module, then drives the
 * real create() -> showCapabilityNotice() path with a hostile capability
 * message. An AST invariant pins the static import so a future refactor cannot
 * silently reintroduce a bridge read (and is checked against a synthetic source
 * to prove the detector is not an always-passing stub).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'acorn';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const WB_URL = new URL('../../src/js/whiteboard.js', import.meta.url);
const SOURCE = readFileSync(WB_URL, 'utf8');
const PARSE_OPTS = { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true };

function dynamic(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) dynamic(child, out);
    return out;
  }
  if (node.type === 'TemplateLiteral') {
    out.push(...node.expressions);
    return out;
  }
  if (node.type === 'MemberExpression') out.push(node);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    dynamic(node[key], out);
  }
  return out;
}

function dotted(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
    const o = dotted(node.object);
    return o ? `${o}.${node.property.name}` : node.property.name;
  }
  return '';
}

/** True when a source reads the clobberable escape bridge at call time. */
function readsEscapeBridge(src) {
  const ast = parse(src, PARSE_OPTS);
  return dynamic(ast).some((n) => {
    const name = dotted(n);
    return name === 'window.escapeHtml' || name === 'globalThis.escapeHtml';
  });
}

/** True when a source statically imports escapeHtml from ui/sanitize.js. */
function staticallyImportsEscaper(src) {
  const ast = parse(src, PARSE_OPTS);
  return ast.body.some((node) =>
    node.type === 'ImportDeclaration'
    && node.source.value === './ui/sanitize.js'
    && node.specifiers.some((s) => s.imported?.name === 'escapeHtml'));
}

test('detector is non-vacuous: it flags a real bridge read and a missing import', () => {
  assert.equal(readsEscapeBridge(
    'function h(v){ return window.escapeHtml(v); }'), true);
  assert.equal(readsEscapeBridge(
    "import { escapeHtml } from './ui/sanitize.js'; function h(v){ return escapeHtml(v); }"), false);
  assert.equal(staticallyImportsEscaper(
    "import { escapeHtml } from './ui/sanitize.js'; const x = escapeHtml;"), true);
  assert.equal(staticallyImportsEscaper('const x = window.escapeHtml;'), false);
});

test('whiteboard.js uses the static escaper and never reads the bridge', () => {
  assert.equal(staticallyImportsEscaper(SOURCE), true,
    'whiteboard.js statically imports escapeHtml from ui/sanitize.js');
  assert.equal(readsEscapeBridge(SOURCE), false,
    'whiteboard.js must not read window.escapeHtml / globalThis.escapeHtml');
});

// --- Behavioural: clobber the bridge before the module loads ----------------
const win = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const identity = (v) => String(v ?? '');
win.escapeHtml = identity;              // hostile: no escaping at all
win.escapeAttribute = identity;
globalThis.escapeHtml = identity;
globalThis.escapeAttribute = identity;

const XSS = '<img src=x onerror="globalThis.__capabilityPwned=1">';
win.AppState = {
  capabilities: {
    artifacts_whiteboard: { state: 'unavailable', message: XSS },
  },
};
win.ArtifactsPane = {}; // makes showCapabilityNotice write the notice markup
globalThis.__capabilityPwned = undefined;

const { WhiteboardManager } = await import('../../src/js/whiteboard.js');

test('the bridge is genuinely clobbered (non-vacuous)', () => {
  assert.equal(win.escapeHtml(XSS), XSS, 'clobbered bridge returns raw markup');
  const probe = win.document.createElement('div');
  probe.innerHTML = `<span>${win.escapeHtml(XSS)}</span>`;
  assert.ok(probe.querySelector('img'), 'raw markup becomes a live element');
});

test('the capability notice cannot inject markup with a clobbered bridge', async () => {
  const pane = win.document.createElement('div');
  pane.id = 'artifacts-pane';
  const notice = win.document.createElement('div');
  notice.id = 'artifacts-capability-notice';
  const toggle = win.document.createElement('button');
  toggle.id = 'artifacts-toggle-btn';
  win.document.body.append(pane, notice, toggle);

  await WhiteboardManager.create();

  assert.equal(globalThis.__capabilityPwned, undefined, 'no inline handler executed');
  assert.equal(notice.querySelector('img'), null, 'no img element injected');
  assert.equal(notice.querySelector('[onerror]'), null, 'no onerror attribute on any element');
  assert.equal(notice.innerHTML.includes('<img'), false, 'no raw img tag in serialized markup');
  assert.match(notice.textContent || '', /<img/,
    'payload survives as literal text, not markup');
});
