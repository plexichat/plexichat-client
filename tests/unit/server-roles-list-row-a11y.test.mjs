// UX-63 regression: server-settings role rows were bare, non-focusable <div>s
// with no accessible name, so keyboard users could not reach a row and screen
// readers announced no combined name for the role. Each row is now a labelled
// tab stop carrying the role name and its count. Plain stubs + scalar/attribute
// assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal globals required by server-roles.js and its transitive imports at load.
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

const { renderRolesList } = await import(
    '../../src/js/modules/servers/parts/server-roles.js?ux63-rows'
);

function render(roles) {
    const list = { innerHTML: '', querySelectorAll: () => [] };
    globalThis.document.getElementById = (id) => (id === 'roles-list' ? list : null);
    renderRolesList('srv1', roles);
    return list.innerHTML;
}

function rowTags(html) {
    return html.match(/<div class="role-item"[^>]*>/g) || [];
}

test('every role row is a labelled tab stop with role name and count', () => {
    const html = render([
        { id: 'r1', name: 'Admin', color: '#ff0000', permissions: { 'server.manage': true, 'roles.manage': true } },
        { id: 'r2', name: 'Moderator', color: '#00ff00', permissions: { 'messages.send': true, 'messages.kick': true, 'voice.connect': true } },
    ]);

    const rows = rowTags(html);
    assert.equal(rows.length, 2, 'one row per role');
    for (const row of rows) {
        assert.match(row, /role="group"/, 'row exposes group semantics');
        assert.match(row, /tabindex="0"/, 'row is in the tab order');
    }
    assert.match(rows[0], /aria-label="[^"]*Admin[^"]*2 permissions[^"]*"/, 'Admin name + count in accessible name');
    assert.match(rows[1], /aria-label="[^"]*Moderator[^"]*3 permissions[^"]*"/, 'Moderator name + count in accessible name');
});

test('a hostile role name is escaped in the row accessible name', () => {
    const rows = rowTags(render([
        { id: 'r3', name: 'A" onmouseover="evil', color: '', permissions: {} },
    ]));
    assert.equal(rows.length, 1, 'row rendered');
    assert.equal(rows[0].includes('onmouseover="evil"'), false, 'no attribute injection');
    assert.match(rows[0], /aria-label="[^"]*&quot;[^"]*0 permissions[^"]*"/, 'quotes escaped in the label');
    assert.match(rows[0], /tabindex="0"/, 'row remains focusable');
});
