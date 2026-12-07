// UX-154: the Create/Edit Role submit handler must be single-shot while its
// create/update request is in flight. A second activation (a double click, or
// Enter in a field, which dispatches submit even while the button is disabled)
// used to fire another write that could interleave on the server and let the
// slower response overwrite the newer role. Sibling async settings actions
// already expose disabled + aria-busy and release them on every outcome; the
// role save now does the same.
// Plain stubs + scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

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
    const submitBtn = stubNode({ textContent: 'Save' });
    const form = stubNode({
        querySelector(sel) { return sel === 'button[type="submit"]' ? submitBtn : null; },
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
        createRole: async () => ({}),
        updateRole: async () => ({}),
        deleteRole: async () => ({}),
        getRoles: async () => [],
    };

    modal.dataset.serverId = 'srv1';
    modal.dataset.roleId = roleId;
    createRoleModal();
    assert.equal(typeof submitHandler, 'function', 'submit listener wired');

    return {
        submitBtn,
        setApi(fn) { globalThis.PlexiAPI.createRole = fn; globalThis.PlexiAPI.updateRole = fn; },
        submit() { return submitHandler({ preventDefault() {} }); },
        restore() { Object.assign(globalThis, saved); },
    };
}

function tick() {
    return new Promise((resolve) => { setImmediate(resolve); });
}

function assertBusy(h) {
    assert.equal(h.submitBtn.disabled, true, 'submit button disabled in flight');
    assert.equal(h.submitBtn.getAttribute('aria-busy'), 'true', 'button aria-busy in flight');
    assert.equal(h.submitBtn.textContent, 'Saving...', 'visible busy label');
}

function assertReleased(h) {
    assert.equal(h.submitBtn.disabled, false, 'submit button re-enabled after settle');
    assert.equal(h.submitBtn.getAttribute('aria-busy'), null, 'button aria-busy cleared');
    assert.equal(h.submitBtn.textContent, 'Save', 'original label restored');
}

test('role save is busy in flight, ignores re-entrant submits, and releases on success', async () => {
    const h = harness('');
    let calls = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    h.setApi(() => { calls += 1; return gate; });
    try {
        const pending = h.submit();
        await tick();
        assert.equal(calls, 1, 'one create request started');
        assertBusy(h);

        // Enter in a field dispatches submit even while the button is disabled.
        await h.submit();
        assert.equal(calls, 1, 're-entrant submit ignored while in flight');
        assertBusy(h);

        release({});
        await pending;
        assertReleased(h);

        // The flag is cleared on settle, so a later save may start again.
        h.setApi(async () => { calls += 1; return {}; });
        await h.submit();
        assert.equal(calls, 2, 'a later save is allowed after settle');
    } finally {
        h.restore();
    }
});

test('role save re-enables the button on a resolved {error} response', async () => {
    const h = harness('role-1');
    let calls = 0;
    h.setApi(() => { calls += 1; return { error: { message: 'Invalid scope' } }; });
    try {
        await h.submit();
        assert.equal(calls, 1, 'one update request started');
        assertReleased(h);
    } finally {
        h.restore();
    }
});

test('role save re-enables the button on a rejected request', async () => {
    const h = harness('');
    let calls = 0;
    h.setApi(() => { calls += 1; throw new Error('network down'); });
    try {
        await h.submit();
        assert.equal(calls, 1, 'one create request started');
        assertReleased(h);
    } finally {
        h.restore();
    }
});
