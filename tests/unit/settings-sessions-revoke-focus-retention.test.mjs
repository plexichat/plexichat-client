// Regression: revoking a session re-renders #sessions-list via loadSessions(),
// which detaches the focused "Revoke" button. Focus must move to the row that
// slid into the removed slot (or the list container when none remain), never
// to <body>. Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
window.escapeCssSelector = (v) => String(v).replace(/["\\]/g, '\\$&');
window.renderSpinner = () => '<span class="spinner"></span>';
window.showToast = () => {};
globalThis.showToast = window.showToast;

const { loadSessions, revokeSession } = await import(
    '../../src/js/settings/sessions/index.js'
);

const SESSIONS = [
    { id: '1', current: false, user_agent: 'Mozilla/5.0 (X11; Linux x86_64)', ip_address: '1.2.3.4', last_activity: '2024-07-01T00:00:00Z' },
    { id: '2', current: false, user_agent: 'Mozilla/5.0 (iPhone)', ip_address: '5.6.7.8', last_activity: '2024-07-02T00:00:00Z' },
];

let sessions = [];
PlexiAPI.getSessions = async () => sessions.map((s) => ({ ...s }));
PlexiAPI.revokeSession = async (id) => {
    sessions = sessions.filter((s) => String(s.id) !== String(id));
    return {};
};

const settle = () => new Promise((r) => setImmediate(r));

function buttons() {
    return document.querySelectorAll('.revoke-session-btn');
}

function setup(list = SESSIONS) {
    document.body.innerHTML = '<div id="sessions-list"></div>';
    sessions = list.map((s) => ({ ...s }));
}

test('revoking the focused session moves focus to the remaining row, not <body>', async () => {
    setup();
    await loadSessions();
    assert.equal(buttons().length, 2, 'two revoke buttons render');

    const first = buttons()[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'first revoke button focused before removal');

    await revokeSession('1');
    await settle();

    assert.equal(buttons().length, 1, 'one session remains after removal');
    assert.equal(document.activeElement === buttons()[0], true,
        'focus moved to the remaining revoke button instead of <body>');
});

test('revoking the last focused session moves focus to the list container, not <body>', async () => {
    setup([SESSIONS[0]]);
    await loadSessions();
    assert.equal(buttons().length, 1, 'one revoke button renders');

    const only = buttons()[0];
    only.focus();
    assert.equal(document.activeElement === only, true, 'revoke button focused before removal');

    await revokeSession('1');
    await settle();

    const list = document.getElementById('sessions-list');
    assert.equal(buttons().length, 0, 'no session rows remain');
    assert.equal(document.activeElement === list, true,
        'focus moved to the list container instead of <body>');
});
