// Regression: handleMembersChunk trusted the gateway-supplied `members`
// value. A non-array payload (or a null/non-object entry) was stored wholesale
// on chunk 0 and later .filter()'ed / .forEach()'ed by renderMembersList,
// throwing and blanking the member sidebar — a remotely triggerable DoS.
// Chunks are also bounded so a hostile gateway cannot grow the roster without
// limit.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
window.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.getAvatarColor = () => '#5865f2';

globalThis.AppState = {
    currentServer: null,
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [],
};

await import('../../src/js/members.js');

function reset() {
    document.body.innerHTML =
        '<div id="members-sidebar"><div class="members-header"><h3></h3></div></div>' +
        '<div id="members-list"></div>';
    AppState.currentServer = { id: 's1' };
    AppState.roles = {};
    AppState.members = {};
}

test('a non-array member chunk cannot blank the member list', () => {
    reset();

    assert.doesNotThrow(
        () => window.handleMembersChunk({ guild_id: 's1', chunk_index: 0, members: 'not-an-array' }),
        'a malformed chunk must not throw',
    );
    assert.ok(Array.isArray(AppState.members.s1), 'cache stays an array');
    assert.equal(AppState.members.s1.length, 0, 'malformed entries are discarded');
    assert.match(
        String(document.querySelector('#members-sidebar .members-header h3').textContent),
        /Members — 0/,
        'the member sidebar header still renders',
    );
});

test('malformed and non-object entries are dropped, duplicates deduplicated', () => {
    reset();

    const members = [
        null,
        undefined,
        42,
        'x',
        { user_id: 'a', username: 'Alice' },
        { user_id: 'a', username: 'Alice again' },
        { id: 'b', username: 'Bob' },
    ];
    assert.doesNotThrow(
        () => window.handleMembersChunk({ guild_id: 's1', chunk_index: 0, members }),
    );
    assert.deepEqual(
        AppState.members.s1.map((m) => String(m.user_id || m.id)),
        ['a', 'b'],
        'only usable, unique member objects survive',
    );
});

test('appended chunks keep the roster bounded', () => {
    reset();
    AppState.currentServer = null; // avoid rendering 6000 DOM nodes in this bound test

    const huge = Array.from({ length: 6000 }, (_, i) => ({ user_id: `u${i}` }));
    assert.doesNotThrow(
        () => window.handleMembersChunk({ guild_id: 's1', chunk_index: 0, members: huge }),
    );
    assert.ok(
        AppState.members.s1.length <= 5000,
        `a single chunk cannot add more than 5000 members (got ${AppState.members.s1.length})`,
    );
});
