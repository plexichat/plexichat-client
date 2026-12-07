// Server-provided channel and category names are untrusted. The channel list
// used to escape them through `window.escapeHtml`, a plain writable global
// installed for legacy scripts. A clobbered bridge (page script, DOM-clobbering
// gadget or load-order race) makes both innerHTML sinks stored-XSS vectors.
// These are the renderers behind every channel switch and gateway rename.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'acorn';
import { Window } from 'happy-dom';

const SOURCE_PATH = new URL('../../src/js/modules/servers/channels.js', import.meta.url);
const source = fs.readFileSync(SOURCE_PATH, 'utf8');

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
// Hostile page script: both escapers become identity functions.
const identity = (value) => String(value ?? '');
win.escapeHtml = identity;
win.escapeAttribute = identity;
win.sanitizeUrl = identity;

const SERVER = '1000000000000000100';
const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

globalThis.AppState = {
    currentUser: { id: '1000000000000000001', username: 'me' },
    currentServer: null,
    currentChannel: null,
    channels: { [SERVER]: [] },
    messages: {},
    unreadCounts: {},
    servers: [],
    relationships: [],
};

const { createChannelItem, renderChannelList } = await import(
    '../../src/js/modules/servers/channels.js');

function assertInert(el, label) {
    // The raw name also reaches a DOM attribute (aria-label), so checking for
    // the literal substring "<img" in serialized HTML is not precise enough.
    // Assert no element was parsed from the payload and that the text survived
    // (escaped text decodes back to the original value in textContent).
    assert.equal(el.querySelector('img'), null, `${label}: payload must not become an element`);
    assert.ok(el.textContent.includes(PAYLOAD), `${label}: payload must render as text`);
    assert.equal(win.__pwned, undefined, `${label}: no injected handler may run`);
}

test('channel name is escaped with the static escaper even with a clobbered bridge', () => {
    assert.equal(win.escapeHtml(PAYLOAD), PAYLOAD, 'bridge really is clobbered (non-vacuous)');
    const item = createChannelItem({
        id: '1000000000000000200',
        name: PAYLOAD,
        channel_type: 'text',
    });
    assertInert(item, 'channel item');
});

test('category name is escaped with the static escaper even with a clobbered bridge', () => {
    document.body.innerHTML = '<div id="channel-list"></div>';
    globalThis.AppState.channels[SERVER] = [
        { id: '1000000000000000300', name: PAYLOAD, channel_type: 'category' },
        { id: '1000000000000000200', name: PAYLOAD, channel_type: 'text', category_id: '1000000000000000300' },
    ];
    renderChannelList(SERVER);
    const list = document.getElementById('channel-list');
    assert.ok(list.querySelector('.channel-category'), 'category rendered');
    assert.ok(list.querySelector('.channel-item'), 'channel rendered');
    assertInert(list, 'channel list');
});

// AST guard so a future refactor cannot silently reintroduce the mutable read
// on a path the behavioural fixtures above do not exercise.
const OPTS = { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, locations: true };

function walk(node, visit) {
    if (!node || typeof node !== 'object') return;
    visit(node);
    for (const key of Object.keys(node)) {
        const value = node[key];
        if (Array.isArray(value)) {
            for (const child of value) walk(child, visit);
        } else if (value && typeof value === 'object') {
            walk(value, visit);
        }
    }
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

function escapeBridgeReads(text) {
    const ast = parse(text, OPTS);
    const hits = [];
    walk(ast, (node) => {
        if (node.type !== 'MemberExpression') return;
        const path = dotted(node);
        const dot = path.lastIndexOf('.');
        if (dot < 0) return;
        const host = path.slice(0, dot);
        const prop = path.slice(dot + 1);
        if ((host === 'window' || host === 'globalThis') && prop === 'escapeHtml') {
            hits.push({ line: node.loc.start.line, path });
        }
    });
    return hits.sort((a, b) => a.line - b.line);
}

function sanitizeImports(text) {
    const ast = parse(text, OPTS);
    const names = new Set();
    walk(ast, (node) => {
        if (node.type !== 'ImportDeclaration') return;
        const from = typeof node.source.value === 'string' ? node.source.value : '';
        if (!/(?:^|\/)sanitize\.js$/.test(from)) return;
        for (const spec of node.specifiers) {
            if (spec.type === 'ImportSpecifier' && spec.imported.type === 'Identifier') {
                names.add(spec.imported.name);
            }
        }
    });
    return names;
}

test('channel renderer has no mutable escaper bridge read', () => {
    assert.ok(sanitizeImports(source).has('escapeHtml'), 'static escaper import');
    assert.deepEqual(escapeBridgeReads(source), []);
    // Non-vacuous: the detector catches both dotted and computed bridge reads
    // but ignores comments and strings.
    const fixture = [
        'const a = window.escapeHtml(v);',
        "const b = globalThis['escapeHtml'](v);",
        '// window.escapeHtml(v);',
        "const s = 'window.escapeHtml(v)';",
    ].join('\n');
    assert.deepEqual(escapeBridgeReads(fixture).map((h) => h.line), [1, 2]);
});
