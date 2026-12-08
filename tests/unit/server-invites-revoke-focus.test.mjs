// Keyboard regression: revoking an invite removes its row (and the focused
// Delete button) from the shared settings list. Focus then fell to <body>, so
// a keyboard user had to tab all the way back into the modal to revoke the
// next invite. Hand focus to the button that takes the removed row's slot, or
// keep a stop on the list when no row remains; a failed revoke returns focus
// to the retryable button. Focus is never stolen when the user moved on.
// Scalar/attribute assertions only -- never compare DOM nodes, so a failing
// assertion cannot deep-serialize a happy-dom tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.showElementLoading = win.showElementLoading = () => {};
win.renderSpinner = () => '<span></span>';

const toasts = [];
win.showToast = globalThis.showToast = (message, type) => {
    toasts.push({ message, type });
};
globalThis.AppState = win.AppState = {
    currentUser: { id: 'u1' },
    currentServer: { id: 's1' },
};

const { loadServerInvites } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

const invite = (code, extra = {}) => ({
    code,
    uses: 1,
    max_uses: 5,
    inviter: { username: `user-${code}` },
    expires_at: '2099-01-01T00:00:00Z',
    ...extra,
});
const tick = () => new Promise((resolve) => { setTimeout(resolve, 10); });

function install(invites, { deleteResult = { success: true }, confirmAnswer = true } = {}) {
    let deleteCalls = 0;
    globalThis.PlexiAPI = win.PlexiAPI = {
        getServerInvites: async () => invites,
        deleteInvite: async () => {
            deleteCalls += 1;
            return typeof deleteResult === 'function' ? deleteResult() : deleteResult;
        },
    };
    win.confirm = () => confirmAnswer;
    document.body.innerHTML = '<div id="server-invites-list"></div>';
    toasts.length = 0;
    return { get deleteCalls() { return deleteCalls; } };
}

const rows = () => [...document.querySelectorAll('#server-invites-list .invite-item')];
const deleteButton = (index) => rows()[index].querySelector('.delete-invite-btn');
// Scalar snapshot of where focus is: the row code hosting it, or a marker.
const focused = () => {
    const el = document.activeElement;
    if (!el) return 'none';
    if (el === document.body) return 'body';
    if (el.id) return `#${el.id}`;
    const row = el.closest?.('.invite-item');
    if (row) return `row:${decodeURIComponent(row.dataset.code || '')}:${el.className}`;
    return `${el.tagName}.${el.className}`;
};

test('revoking from the keyboard hands focus to the next invite button', async () => {
    install([invite('a1'), invite('a2'), invite('a3')]);
    await loadServerInvites('s1');

    const btn = deleteButton(1);
    btn.focus();
    btn.click();
    await tick();

    assert.equal(rows().length, 2, 'the revoked row is gone');
    assert.equal(focused(), 'row:a3:btn btn-small btn-danger delete-invite-btn',
        'focus lands on the button that took the removed row slot');
});

test('revoking the last invite keeps a focus stop on the list', async () => {
    install([invite('only')]);
    await loadServerInvites('s1');

    const btn = deleteButton(0);
    btn.focus();
    btn.click();
    await tick();

    const list = document.getElementById('server-invites-list');
    assert.equal(rows().length, 0);
    assert.equal(focused(), '#server-invites-list', 'focus stays inside the settings pane');
    assert.equal(list.getAttribute('tabindex'), '-1', 'the list becomes programmatically focusable');
});

test('a failed revoke returns focus to the retryable button', async () => {
    install([invite('a1')], {
        deleteResult: { error: { code: 403, message: 'not the invite owner' } },
    });
    await loadServerInvites('s1');

    const btn = deleteButton(0);
    btn.focus();
    btn.click();
    await tick();

    assert.equal(focused(), 'row:a1:btn btn-small btn-danger delete-invite-btn');
    assert.equal(btn.disabled, false, 'the retried control is usable again');
});

test('a pointer-initiated revoke does not move focus', async () => {
    install([invite('a1'), invite('a2')]);
    await loadServerInvites('s1');

    deleteButton(0).click();
    await tick();

    assert.equal(rows().length, 1);
    assert.equal(focused(), 'body',
        'nothing was focused by the click, so nothing is reclaimed');
});

test('focus is not stolen if the user moved on while revoke was pending', async () => {
    let resolveDelete;
    install([invite('a1'), invite('a2')], {
        deleteResult: () => new Promise((resolve) => { resolveDelete = resolve; }),
    });
    await loadServerInvites('s1');

    const btn = deleteButton(0);
    btn.focus();
    btn.click();
    await tick();
    deleteButton(1).focus();
    resolveDelete({ success: true });
    await tick();

    assert.equal(focused(), 'row:a2:btn btn-small btn-danger delete-invite-btn',
        'the user-chosen focus target wins over post-remove restoration');
});
