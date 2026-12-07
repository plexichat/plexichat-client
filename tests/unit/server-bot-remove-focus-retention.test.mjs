// Regression: removing a bot rebuilds the bounded #server-bots-list and
// detaches the focused "Remove" button. Focus must land on the action button
// in the row that slid into the removed slot (or on the list container when
// none remain), never on <body>. Scalar/boolean assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.showElementLoading = () => {};
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
window.showToast = () => {};
globalThis.showToast = window.showToast;

const state = { currentServer: { id: 'srv-1' }, currentUser: { id: 'acct-1' } };
globalThis.AppState = state;
window.AppState = state;

const INITIAL = () => [
    { application_id: 'app-1', app_name: 'Bot One', status: 'active' },
    { application_id: 'app-2', app_name: 'Bot Two', status: 'active' },
];

let bots = INITIAL();
globalThis.PlexiAPI = {
    getApprovedBots: async () => bots.map((b) => ({ ...b })),
    getBotRequests: async () => [],
    removeApprovedBot: async (serverId, appId) => {
        bots = bots.filter((b) => String(b.application_id) !== String(appId));
        return {};
    },
    reviewBotRequest: async () => ({}),
};
window.PlexiAPI = globalThis.PlexiAPI;

const extras = await import('../../src/js/modules/servers/parts/server-extras.js');

const settle = () => new Promise((r) => setImmediate(r));

function setup(onlyOne = false) {
    document.body.innerHTML = '<div id="server-bots-list"></div>';
    bots = INITIAL();
    if (onlyOne) bots = bots.slice(0, 1);
}

function rows() {
    return document.querySelectorAll('#server-bots-list .bot-item');
}

function removeButtons() {
    return document.querySelectorAll('#server-bots-list .remove-bot-btn');
}

test('removing the focused bot moves focus to the replacement row, not <body>', async () => {
    setup();
    await extras.loadServerBots('srv-1');
    assert.equal(removeButtons().length, 2, 'two remove buttons render');

    const first = removeButtons()[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'first remove button focused before removal');

    first.click();
    await settle();
    await settle();

    assert.equal(rows().length, 1, 'one bot remains after removal');
    assert.equal(document.activeElement === removeButtons()[0], true,
        'focus moved to the remaining remove button instead of <body>');
});

test('removing the last focused bot moves focus to the list container, not <body>', async () => {
    setup(true);
    await extras.loadServerBots('srv-1');
    assert.equal(removeButtons().length, 1, 'one remove button renders');

    const only = removeButtons()[0];
    only.focus();
    assert.equal(document.activeElement === only, true, 'remove button focused before removal');

    only.click();
    await settle();
    await settle();

    const list = document.getElementById('server-bots-list');
    assert.equal(rows().length, 0, 'no bot rows remain');
    assert.equal(document.activeElement === list, true,
        'focus moved to the list container instead of <body>');
    assert.equal(list.getAttribute('tabindex'), '-1', 'list is a focus stop');
});

test('approving the focused request moves focus to the replacement row, not <body>', async () => {
    document.body.innerHTML = '<div id="server-bots-list"></div>' +
        '<div id="server-bot-requests-list"></div>';
    bots = INITIAL();
    let requests = [
        { id: 'req-1', application_id: 'app-1', reason: 'r1', status: 'pending' },
        { id: 'req-2', application_id: 'app-2', reason: 'r2', status: 'pending' },
    ];
    globalThis.PlexiAPI.getBotRequests = async () => requests.map((r) => ({ ...r }));
    globalThis.PlexiAPI.reviewBotRequest = async (serverId, reqId) => {
        requests = requests.filter((r) => String(r.id) !== String(reqId));
        return {};
    };

    await extras.loadServerBots('srv-1');
    const buttons = document.querySelectorAll('#server-bot-requests-list .approve-request-btn');
    assert.equal(buttons.length, 2, 'two approve buttons render');

    const first = buttons[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'first approve button focused before approval');

    first.click();
    await settle();
    await settle();
    await settle();

    const remaining = document.querySelectorAll('#server-bot-requests-list .approve-request-btn');
    assert.equal(remaining.length, 1, 'one request remains after approval');
    assert.equal(document.activeElement === remaining[0], true,
        'focus moved to the remaining approve button instead of <body>');
});
