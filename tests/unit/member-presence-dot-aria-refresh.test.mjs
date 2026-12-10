// Regression: a member-row presence dot is painted as role="img" with an
// accessible name derived from the allowlisted presence class, but the two
// in-place presence paths (updateMemberPresenceInPlace and the member branch
// of updateFriendPresence) rewrote only the dot's className. The retained node
// kept announcing its previous name -- "Online" after the member went Away or
// Busy -- until the whole row was rebuilt. The in-place refresh now writes the
// class and the name from the same whitelisted token, matching the paint path.
//
// Attribute/scalar assertions only: the dots are plain happy-dom nodes and the
// test never deep-diffs DOM objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.escapeCssSelector = (value) =>
    String(value).replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
globalThis.AppState = {
    currentUser: { id: '1', username: 'me' },
    relationships: [],
    members: {},
    currentServer: null,
};

const { updateFriendPresence, updateMemberPresenceInPlace } =
    await import('../../src/js/friends/events/index.js');
const { normalizePresenceStatus, presenceDotLabel } =
    await import('../../src/js/ui/member-render-safety.js');

const USER_ID = '2';

function mountRows(dotMarkup = '<span class="presence-dot online" role="img" aria-label="Online"></span>') {
    document.body.innerHTML = `
        <div class="friend-item" data-user-id="${USER_ID}">
            ${dotMarkup}
            <span class="friend-status">Online</span>
        </div>
        <div class="member-item" data-user-id="${USER_ID}">
            ${dotMarkup}
        </div>
    `;
    return {
        friendDot: document.querySelector('.friend-item .presence-dot'),
        memberDot: document.querySelector('.member-item .presence-dot'),
    };
}

test('in-place member presence updates refresh the announced name with the class', () => {
    const { memberDot } = mountRows();

    updateMemberPresenceInPlace(USER_ID, 'idle');
    assert.equal(memberDot.className, 'presence-dot idle');
    assert.equal(memberDot.getAttribute('aria-label'), 'Idle');

    updateMemberPresenceInPlace(USER_ID, 'dnd');
    assert.equal(memberDot.className, 'presence-dot dnd');
    assert.equal(memberDot.getAttribute('aria-label'), 'Do Not Disturb',
        'the retained node must not keep announcing the previous status');

    updateMemberPresenceInPlace(USER_ID, 'offline');
    assert.equal(memberDot.getAttribute('aria-label'), 'Offline');
});

test('in-place updates keep the row-level is-offline class in step with the dot', () => {
    const { memberDot } = mountRows();
    const memberItem = memberDot.closest('.member-item');

    updateMemberPresenceInPlace(USER_ID, 'offline');
    assert.equal(memberItem.classList.contains('is-offline'), true,
        'an offline dot must carry the class members.css keys the recede on');

    updateMemberPresenceInPlace(USER_ID, 'online');
    assert.equal(memberItem.classList.contains('is-offline'), false,
        'coming back online must drop the recede class with the dot state');
});

test('the lightweight friend-presence helper keeps the member dot name in sync too', () => {
    const { memberDot } = mountRows();

    updateFriendPresence(USER_ID, 'idle');
    assert.equal(memberDot.className, 'presence-dot idle');
    assert.equal(memberDot.getAttribute('aria-label'), 'Idle');
});

test('the in-place name agrees with the member-list paint path for every token', () => {
    const { memberDot } = mountRows();
    for (const token of ['online', 'idle', 'dnd', 'offline', 'invisible', 'ONLINE']) {
        updateMemberPresenceInPlace(USER_ID, token);
        const painted = normalizePresenceStatus(token);
        assert.equal(memberDot.className, `presence-dot ${painted}`, `class for ${token}`);
        assert.equal(memberDot.getAttribute('aria-label'), presenceDotLabel(painted), `name for ${token}`);
    }
});

test('hostile presence values still degrade to an offline dot and name', () => {
    const { memberDot } = mountRows();
    updateMemberPresenceInPlace(USER_ID, 'online" onmouseover="alert(1)');
    assert.equal(memberDot.className, 'presence-dot offline');
    assert.equal(memberDot.getAttribute('aria-label'), 'Offline');
});

test('the in-place refresh installs the image role on a dot that lacks it', () => {
    const { memberDot } = mountRows('<span class="presence-dot online"></span>');
    assert.equal(memberDot.getAttribute('role'), null);
    updateMemberPresenceInPlace(USER_ID, 'online');
    assert.equal(memberDot.getAttribute('role'), 'img');
    assert.equal(memberDot.getAttribute('aria-label'), 'Online');
});
