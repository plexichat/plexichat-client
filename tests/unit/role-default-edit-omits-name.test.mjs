// Regression: editing the default (@everyone) role always failed. Its name
// field is disabled (the name is locked), but the submit handler still put
// `name` in the PATCH body. The backend treats any present name key on the
// default role as a rename attempt and rejects the whole update, so changing
// its colour or permissions surfaced an error. A disabled field must be
// omitted, while ordinary roles and creation keep sending the name.
// Plain stubs + scalar assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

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

function harness({ roleId = '', name = 'Moderator', nameDisabled = false } = {}) {
    const saved = {
        document: globalThis.document,
        window: globalThis.window,
        PlexiAPI: globalThis.PlexiAPI,
        AppState: globalThis.AppState,
    };
    const nodes = Object.create(null);
    nodes['role-error'] = stubNode();
    nodes['role-name'] = stubNode({ value: name, disabled: nameDisabled });
    nodes['role-color'] = stubNode({ value: '#99aab5' });
    nodes['role-hoist'] = stubNode();
    nodes['role-mentionable'] = stubNode();

    const calls = [];
    let submitHandler = null;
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
    globalThis.window = { showToast() {} };
    globalThis.AppState = {
        servers: [], permissions: {}, currentUser: { id: 'me' },
        currentServer: { id: 'srv1' }, roles: {},
    };
    globalThis.PlexiAPI = {
        createRole: async (serverId, data) => { calls.push({ op: 'create', serverId, data }); return {}; },
        updateRole: async (serverId, id, data) => { calls.push({ op: 'update', serverId, roleId: id, data }); return {}; },
        deleteRole: async () => ({}),
    };

    modal.dataset.serverId = 'srv1';
    modal.dataset.roleId = roleId;
    createRoleModal();

    return {
        calls,
        error: nodes['role-error'],
        name: nodes['role-name'],
        submit() { return submitHandler({ preventDefault() {} }); },
        restore() { Object.assign(globalThis, saved); },
    };
}

test('editing the default role omits the locked name from the update payload', async () => {
    const h = harness({ roleId: 'role-default', name: 'everyone', nameDisabled: true });
    try {
        await h.submit();
        assert.equal(h.calls.length, 1, 'one update request is sent');
        const [call] = h.calls;
        assert.equal(call.op, 'update');
        assert.equal(call.roleId, 'role-default');
        assert.equal('name' in call.data, false, 'the disabled name is not echoed to the server');
        assert.equal(call.data.color, '#99aab5', 'the editable colour is still sent');
        assert.deepEqual(call.data.permissions, {}, 'the permission map is still sent');
        assert.equal(h.error.textContent, '', 'no error is shown');
    } finally {
        h.restore();
    }
});

test('editing an ordinary role still sends the trimmed name', async () => {
    const h = harness({ roleId: 'role-1', name: '  Moderator  ' });
    try {
        await h.submit();
        assert.equal(h.calls.length, 1);
        assert.equal(h.calls[0].data.name, 'Moderator');
    } finally {
        h.restore();
    }
});

test('creating a role still sends the name', async () => {
    const h = harness({ name: '  Helper  ' });
    try {
        await h.submit();
        assert.equal(h.calls.length, 1);
        assert.equal(h.calls[0].op, 'create');
        assert.equal(h.calls[0].data.name, 'Helper');
    } finally {
        h.restore();
    }
});

test('an empty editable name is rejected before any request', async () => {
    const h = harness({ name: '   ' });
    try {
        await h.submit();
        assert.equal(h.calls.length, 0, 'no request for a blank name');
        assert.equal(h.error.textContent, 'Role name is required');
        assert.equal(h.name.getAttribute('aria-invalid'), 'true');
    } finally {
        h.restore();
    }
});
