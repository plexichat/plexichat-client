// UX-51 regression: server role create/edit save feedback. The async
// PlexiAPI.createRole()/updateRole() round-trip in createRoleModal() used to
// let a thrown network error escape the submit handler entirely, leaving the
// assertive #role-error alert region empty. Assistive tech therefore never
// learned that the save failed. A rejected request must now be routed through
// the same announced node used for a resolved {error} response.
// Plain stubs + scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC_URL = new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url);

// Minimal globals required by server-roles.js' transitive imports at load.
globalThis.window = { showToast() {}, PlexiAPI: null };
globalThis.document = {
    createElement: () => ({ style: {} }),
    getElementById: () => null,
    body: { appendChild() {} },
    querySelectorAll: () => [],
};
globalThis.AppState = { servers: [], permissions: {}, roles: {} };
globalThis.showElementLoading = () => {};
globalThis.Event = function Event() {};

const { createRoleModal } = await import('../../src/js/modules/servers/parts/server-roles.js');

function attrBag() {
    const attrs = Object.create(null);
    return {
        attrs,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return k in attrs ? attrs[k] : null; },
        removeAttribute(k) { delete attrs[k]; },
    };
}

function stubNode(extra = {}) {
    return Object.assign({
        textContent: '',
        value: '',
        checked: false,
        disabled: false,
        dataset: Object.create(null),
        classList: { add() {}, remove() {}, toggle() {} },
        addEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        appendChild() {},
    }, attrBag(), extra);
}

function harness(roleId = '') {
    const saved = {
        document: globalThis.document,
        window: globalThis.window,
        PlexiAPI: globalThis.PlexiAPI,
        AppState: globalThis.AppState,
    };
    const nodes = Object.create(null);
    nodes['role-error'] = stubNode();
    nodes['role-name'] = stubNode({ value: 'Moderator' });
    nodes['role-color'] = stubNode({ value: '#99aab5' });
    nodes['role-hoist'] = stubNode();
    nodes['role-mentionable'] = stubNode();

    let submitHandler = null;
    let successToasts = 0;
    const form = stubNode({
        addEventListener(type, fn) { if (type === 'submit') submitHandler = fn; },
    });
    const overlay = stubNode();
    const modal = stubNode({
        querySelector(sel) {
            if (sel === '#role-form') return form;
            if (sel === '.modal-overlay') return overlay;
            return null; // perm filter / select-all / clear are optional
        },
        querySelectorAll() { return []; },
    });

    globalThis.document = {
        createElement() { return modal; },
        getElementById(id) { return nodes[id] ?? null; },
        body: { appendChild() {} },
        querySelectorAll() { return []; },
        activeElement: null,
    };
    globalThis.window = {
        showToast(level) { if (level !== 'error') successToasts += 1; },
    };
    globalThis.AppState = {
        servers: [], permissions: {}, currentUser: { id: 'me' },
        currentServer: { id: 'srv1' }, roles: {},
    };
    globalThis.PlexiAPI = {
        createRole: async () => ({}),
        updateRole: async () => ({}),
        deleteRole: async () => ({}),
    };

    modal.dataset.serverId = 'srv1';
    modal.dataset.roleId = roleId;
    createRoleModal();

    return {
        error: nodes['role-error'],
        name: nodes['role-name'],
        setApi(fn) { globalThis.PlexiAPI.createRole = fn; globalThis.PlexiAPI.updateRole = fn; },
        submit() { return submitHandler({ preventDefault() {} }); },
        get successToasts() { return successToasts; },
        restore() { Object.assign(globalThis, saved); },
    };
}

async function run(roleId, fn) {
    const h = harness(roleId);
    try {
        h.setApi(fn);
        await h.submit();
        return h;
    } finally {
        h.restore();
    }
}

test('createRole rejection is surfaced in the announced #role-error region', async () => {
    const h = await run('', async () => { throw new Error('network down'); });
    assert.equal(h.error.textContent, 'network down', 'the thrown network error is surfaced');
    assert.equal(h.name.getAttribute('aria-invalid'), 'true', 'field flagged like other save errors');
    assert.equal(h.successToasts, 0, 'no success toast after a failed save');
});

test('updateRole rejection is surfaced in the announced #role-error region', async () => {
    const h = await run('role-1', async () => { throw new Error('edit offline'); });
    assert.equal(h.error.textContent, 'edit offline', 'the edit-path network error is surfaced');
    assert.equal(h.successToasts, 0, 'no success toast after a failed save');
});

test('a rejected error without a message still writes a fallback', async () => {
    const h = await run('', async () => { throw {}; });
    assert.equal(h.error.textContent, 'Failed to save role', 'a fallback message is announced');
});

test('a resolved {error} response is still announced', async () => {
    const h = await run('', async () => ({ error: { message: 'Invalid scope' } }));
    assert.equal(h.error.textContent, 'Invalid scope', 'resolved server error still announced');
});

test('the save try/catch routes failures into the assertive alert node', () => {
    const src = readFileSync(SRC_URL, 'utf8');
    assert.match(src, /try \{\s*if \(roleId\) \{\s*result = await PlexiAPI\.updateRole/, 'API call is guarded');
    assert.match(
        src,
        /\} catch \(err\) \{\s*\/\/[\s\S]*?showRoleError\(\(err && err\.message\) \|\| 'Failed to save role'\)/,
        'caught error routes to showRoleError',
    );
    const tag = src.match(/<div[^>]*id="role-error"[^>]*>/);
    assert.ok(tag, '#role-error node exists');
    assert.match(tag[0], /role="alert"/, 'error node is an alert');
    assert.match(tag[0], /aria-live="assertive"/, 'error node is assertive');
});
