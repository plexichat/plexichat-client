/**
 * Regression: two PlexiSuite `innerHTML` templates interpolated app data
 * through the mutable `window.escapeHtml` bridge:
 *
 *   - PlexiStash share panel title (`state.item.title`, attacker-influenced).
 *   - Launcher "upload to Stash" dialog (a picked file's `name`).
 *
 * `window.escapeHtml` is installed as a plain writable global by ui/index.js.
 * Any page script, DOM-clobbering gadget or load-order race can replace it with
 * an identity function, turning both templates into stored-XSS sinks. The fix
 * routes both through the static `escapeHtml` from `ui/sanitize.js`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'acorn';
import { Window } from 'happy-dom';

const CLIENT = new URL('../../', import.meta.url);
const STASH_WORKSPACE = 'src/js/suite/apps/plexistash/workspace.js';
const LOCAL_FILES = 'src/js/suite/launcher/local-files.js';
const TARGETS = [STASH_WORKSPACE, LOCAL_FILES];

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
    if (node.type === 'MemberExpression' && node.property.type === 'Identifier'
        && !node.computed) {
        const base = dotted(node.object);
        return base ? `${base}.${node.property.name}` : '';
    }
    if (node.type === 'MemberExpression' && node.computed
        && node.property.type === 'Literal'
        && typeof node.property.value === 'string') {
        const base = dotted(node.object);
        return base ? `${base}.${node.property.value}` : '';
    }
    return '';
}

/** Reads of `window.escapeHtml` / `globalThis['escapeHtml']` (AST, not comments). */
function bridgeReads(source) {
    const hosts = new Set(['window', 'globalThis']);
    const hits = [];
    for (const node of allNodes(parse(source, PARSE_OPTS))) {
        if (node.type !== 'MemberExpression') continue;
        const name = dotted(node);
        const dot = name.lastIndexOf('.');
        if (dot < 0) continue;
        if (hosts.has(name.slice(0, dot)) && name.slice(dot + 1) === 'escapeHtml') {
            hits.push(name);
        }
    }
    return hits.sort();
}

/** Static `import { escapeHtml } from '.../sanitize.js'` declarations. */
function staticEscapeImports(source) {
    const names = [];
    for (const node of allNodes(parse(source, PARSE_OPTS))) {
        if (node.type !== 'ImportDeclaration') continue;
        if (!/sanitize\.js$/.test(String(node.source.value))) continue;
        for (const spec of node.specifiers) {
            if (spec.type === 'ImportSpecifier' && spec.imported.name === 'escapeHtml') {
                names.push(spec.imported.name);
            }
        }
    }
    return names;
}

test('suite innerHTML modules import the static escaper and never read the mutable bridge', () => {
    let escaperCalls = 0;
    for (const rel of TARGETS) {
        const source = fs.readFileSync(new URL(rel, CLIENT), 'utf8');
        assert.ok(staticEscapeImports(source).includes('escapeHtml'),
            `${rel} must statically import escapeHtml from ui/sanitize.js`);
        assert.deepEqual(bridgeReads(source), [],
            `${rel} must not read the mutable window.escapeHtml bridge`);
        const calls = allNodes(parse(source, PARSE_OPTS))
            .filter((node) => node.type === 'CallExpression' && dotted(node.callee) === 'escapeHtml');
        escaperCalls += calls.length;
    }
    assert.ok(escaperCalls >= 2, `expected real escaper call sites, saw ${escaperCalls}`);
});

test('self-test: the bridge detector catches reads and ignores comments/imports', () => {
    const source = [
        "import { escapeHtml } from '../../ui/sanitize.js';",
        '// window.escapeHtml(v);',
        "const identity = window.escapeHtml;",
        "const c = globalThis['escapeHtml'](v);",
        'const safe = escapeHtml(v);',
    ].join('\n');
    assert.deepEqual(bridgeReads(source), ['globalThis.escapeHtml', 'window.escapeHtml']);
    assert.deepEqual(staticEscapeImports(source), ['escapeHtml']);
});

test('both innerHTML sinks interpolate the static escaper, not the bridge', () => {
    const stash = fs.readFileSync(new URL(STASH_WORKSPACE, CLIENT), 'utf8');
    assert.match(stash, /Share .*\$\{escapeHtmlText\(state\.item\.title/);
    assert.match(stash, /function escapeHtmlText[\s\S]*?return escapeHtml\(/);

    const launcher = fs.readFileSync(new URL(LOCAL_FILES, CLIENT), 'utf8');
    assert.match(launcher, /\$\{escapeHtml\(filename\)\}/);
});

test('the static escaper is immune to a clobbered window.escapeHtml bridge', async () => {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    // Simulate a page script / DOM-clobbering gadget replacing the bridge with
    // an identity function (the exact clobber this regression guards against).
    window.escapeHtml = (value) => String(value);

    const { escapeHtml } = await import('../../src/js/ui/sanitize.js');
    const payload = 'evil"><img src=x onerror="window.__pwned=1">.txt';
    const html = escapeHtml(payload);
    assert.ok(!html.includes('<img'), 'attacker markup escaped by the static escaper');
    assert.ok(html.includes('&lt;img') && html.includes('&quot;'));
    assert.notEqual(escapeHtml(payload), window.escapeHtml(payload),
        'static escaper does not delegate to the mutable bridge');
});
