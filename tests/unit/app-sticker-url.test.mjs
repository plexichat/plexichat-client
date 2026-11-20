// Sticker metadata is server-provided. The composer's sticker picker must gate
// each URL through the *static* sanitizer before it is sent as a persisted
// embed: `window.sanitizeUrl` is a plain writable bridge installed for legacy
// scripts, so another page script, a DOM-clobbering gadget or a load-order race
// can replace it with an identity function and let a `javascript:`/`data:` URL
// reach a stored embed (and then live markup downstream). The original gate
// read that mutable bridge, which made the stored-XSS guard bypassable.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'acorn';
import { Window } from 'happy-dom';

const shell = fs.readFileSync(
    new URL('../../src/js/app/listeners-shell.js', import.meta.url), 'utf8');
const attachments = fs.readFileSync(
    new URL('../../src/js/app/attachments.js', import.meta.url), 'utf8');

const OPTS = {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowHashBang: true,
    locations: true,
};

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

/** Every read of the mutable URL-sanitizer bridge, including computed access. */
function urlBridgeReads(source) {
    const ast = parse(source, OPTS);
    const hits = [];
    walk(ast, (node) => {
        if (node.type !== 'MemberExpression') return;
        const path = dotted(node);
        const dot = path.lastIndexOf('.');
        if (dot < 0) return;
        const host = path.slice(0, dot);
        const prop = path.slice(dot + 1);
        if ((host === 'window' || host === 'globalThis') && prop === 'sanitizeUrl') {
            hits.push({ line: node.loc.start.line, path });
        }
    });
    return hits.sort((a, b) => a.line - b.line);
}

/** Named imports coming from a `.../sanitize.js` module (static imports only). */
function sanitizeImports(source) {
    const ast = parse(source, OPTS);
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

test('sticker embeds only carry web URLs through the static sanitizer', () => {
    assert.match(
        shell,
        /import \{[^}]*\bsanitizeUrl\b[^}]*\} from ['"]\.\.\/ui\/sanitize\.js['"]/,
        'the sanitizer must be imported statically from ui/sanitize.js',
    );
    assert.match(shell, /sanitizeUrl\(sticker && sticker\.url, \['http:', 'https:'\]\)/);
    assert.deepEqual(urlBridgeReads(shell), [], 'no mutable window/globalThis URL bridge read');
    assert.match(shell, /if \(!safeStickerUrl\)/);
    assert.doesNotMatch(shell, /url: sticker\.url,/);
});

test('the attachment queue guard is shared by both entry points', () => {
    assert.match(attachments, /export function queueAttachmentError\(file\)/);
    assert.match(shell, /queueAttachmentError\(file\)/);
});

test('bridge detector is non-vacuous: violations are caught, comments/strings are not', () => {
    const source = [
        'const a = window.sanitizeUrl(v);',
        "const b = globalThis['sanitizeUrl'](v);",
        '// window.sanitizeUrl(v);',
        "const s = 'globalThis.sanitizeUrl(v)';",
        "import { sanitizeUrl } from '../ui/sanitize.js';",
        'const c = sanitizeUrl(v);',
        '',
    ].join('\n');
    assert.deepEqual(urlBridgeReads(source).map((h) => h.line), [1, 2]);
    assert.deepEqual(urlBridgeReads(source).map((h) => h.path), [
        'window.sanitizeUrl', 'globalThis.sanitizeUrl',
    ]);
    assert.ok(sanitizeImports(source).has('sanitizeUrl'));
    assert.deepEqual([...sanitizeImports('const m = await import("./sanitize.js");')], []);
});

test('a clobbered URL bridge cannot smuggle an active URL past the static sanitizer', async () => {
    const win = new Window({ url: 'https://plexichat.example' });
    globalThis.window = win;
    // Simulate a hostile page script replacing the legacy bridge wholesale.
    win.sanitizeUrl = (value) => String(value ?? '');
    assert.equal(win.sanitizeUrl('javascript:alert(1)'), 'javascript:alert(1)',
        'the bridge really is clobbered (non-vacuous test)');

    const { sanitizeUrl } = await import('../../src/js/ui/sanitize.js');
    assert.equal(sanitizeUrl('javascript:alert(1)', ['http:', 'https:']), '');
    assert.equal(sanitizeUrl('data:text/html,<svg onload=alert(1)>', ['http:', 'https:']), '');
    assert.equal(sanitizeUrl('/\t/evil.example/x.png', ['http:', 'https:']), '');
    assert.equal(sanitizeUrl('https://img.example/sticker.png', ['http:', 'https:']),
        'https://img.example/sticker.png');
});
