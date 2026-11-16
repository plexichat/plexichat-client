/**
 * PlexiBoard presence: collaborator normalization, the avatar stack (with
 * self/idle styling and overflow), and live/reconnecting/offline indicators.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    CONNECTION_STATES,
    connectionLabel,
    normalizeCollaborators,
    normalizeConnection,
    renderCollaboratorPresence,
    renderConnectionIndicator,
    updateConnectionState,
} = await import('../../src/js/suite/apps/plexiboard/presence.js');

const PEOPLE = [
    { id: 1, username: 'Ada Lovelace', is_self: true },
    { user_id: 2, display_name: 'Grace Hopper', state: 'idle' },
    { id: 3, name: '<img src=x onerror=alert(1)>' },
    { name: 'No id' },
];

test('connection states are bounded and labelled', () => {
    assert.deepEqual([...CONNECTION_STATES], ['live', 'reconnecting', 'offline']);
    assert.equal(normalizeConnection('live'), 'live');
    assert.equal(normalizeConnection('hacked'), 'offline');
    assert.equal(connectionLabel('reconnecting'), 'Reconnecting…');
    assert.equal(connectionLabel('offline'), 'Offline');
});

test('normalizeCollaborators maps fields, computes initials and drops invalid rows', () => {
    const people = normalizeCollaborators(PEOPLE);
    assert.equal(people.length, 3);
    assert.equal(people[0].id, '1');
    assert.equal(people[0].initials, 'AL');
    assert.equal(people[0].isSelf, true);
    assert.equal(people[1].id, '2');
    assert.equal(people[1].initials, 'GH');
    assert.equal(people[1].isIdle, true);
    assert.equal(normalizeCollaborators(null).length, 0);
});

test('renderCollaboratorPresence renders avatars, self/idle state and overflow', () => {
    let clicked = null;
    const root = renderCollaboratorPresence({
        collaborators: PEOPLE,
        connection: 'live',
        max: 2,
        onCollaborator: (person) => { clicked = person; },
    });
    const avatars = root.querySelectorAll('.plexiboard-avatar');
    assert.equal(avatars.length, 2);
    assert.ok(avatars[0].classList.contains('is-self'));
    assert.ok(avatars[1].classList.contains('is-idle'));
    assert.equal(root.querySelector('.plexiboard-avatar-overflow').textContent, '+1');
    avatars[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(clicked.id, '1');

    const unsafe = renderCollaboratorPresence({ collaborators: [PEOPLE[2]] });
    assert.equal(unsafe.querySelector('img'), null, 'untrusted name is text, not markup');
});

test('connection indicator announces state and updates in place', () => {
    const badge = renderConnectionIndicator('reconnecting');
    assert.equal(badge.dataset.connection, 'reconnecting');
    assert.equal(badge.getAttribute('aria-live'), 'polite');
    assert.match(badge.textContent, /Reconnecting/);
    updateConnectionState({ querySelector: () => badge }, 'offline');
    assert.equal(badge.dataset.connection, 'offline');
    assert.match(badge.textContent, /Offline/);
    assert.equal(badge.querySelector('i').className, 'ph ph-wifi-slash plexiboard-connection-icon');
    const wrapped = renderCollaboratorPresence({ connection: 'live' });
    updateConnectionState(wrapped, 'live');
    assert.equal(wrapped.querySelector('.plexiboard-connection').dataset.connection, 'live');
});
