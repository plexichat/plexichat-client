// A11y: the federated Join remote-member row opened the user profile but used
// to be a plain <div> wired only through a click handler — keyboard and
// screen-reader users had no way to activate it. The row is now a labelled
// button in the Tab order, and Enter / Space run through the exact same
// el.click() -> showRemoteUserProfile path as a pointer click. The row is
// never removed by activation, so keyboard focus stays on the persistent
// opener across the profile modal's open/close (no stranded focus).
// Assertions are scalar (attribute strings, captured ids, focus identity) —
// no happy-dom DOM deep diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const JS_PATH = new URL('../../src/js/join.js', import.meta.url);
const SRC_PATH = new URL('../../src/js/join.js', import.meta.url);

test('remote-member row source is a labelled keyboard button', async () => {
    const source = await readFile(SRC_PATH, 'utf8');
    const start = source.indexOf('createRemoteMemberElement(user)');
    const end = source.indexOf('updateRemoteUserPresence(', start);
    assert.ok(start >= 0 && end > start, 'row builder block is present');
    const block = source.slice(start, end);
    assert.match(block, /setAttribute\(\s*['"]role['"]\s*,\s*['"]button['"]\s*\)/, 'row exposes button semantics');
    assert.match(block, /\.tabIndex\s*=\s*0/, 'row is a keyboard tab stop');
    assert.match(block, /setAttribute\(\s*['"]aria-label['"]/, 'row has an accessible name');
    assert.match(block, /addEventListener\(\s*['"]keydown['"]/, 'row handles keydown');
});

test('Enter and Space open the profile through the same path as a click, keeping focus', async () => {
    const window = new Window({ url: 'https://localhost/' });
    globalThis.window = window;
    globalThis.document = window.document;
    // Keep import-time init() harmless: loadJoins resolves an empty roster,
    // no PlexiWebSocket is present, and addJoinIndicators returns early.
    globalThis.PlexiAPI = { request: async () => ({ Joins: [] }) };

    const { PlexiJoin } = await import('../../src/js/join.js');

    const opened = [];
    const original = PlexiJoin.showRemoteUserProfile;
    PlexiJoin.showRemoteUserProfile = (u) => { opened.push(String(u.id)); };

    try {
        const user = {
            id: 42, instance_id: 'inst-a', username: 'alice',
            avatar_url: '', presence: 'online', custom_status: 'hi',
        };
        const row = PlexiJoin.createRemoteMemberElement(user);
        document.body.appendChild(row);

        assert.equal(row.getAttribute('role'), 'button');
        assert.equal(row.tabIndex, 0);
        assert.ok(row.getAttribute('aria-label'), 'row has an accessible name');

        for (const key of ['Enter', ' ']) {
            opened.length = 0;
            row.focus();
            row.dispatchEvent(new window.KeyboardEvent('keydown', {
                key, bubbles: true, cancelable: true,
            }));
            assert.deepEqual(opened, ['42'], `${key} opens the profile like a click`);
            assert.equal(document.activeElement, row,
                `${key} leaves focus on the persistent opener (no stranded focus)`);
        }

        // Pointer path is identical.
        opened.length = 0;
        row.click();
        assert.deepEqual(opened, ['42'], 'click opens the profile');
    } finally {
        PlexiJoin.showRemoteUserProfile = original;
        delete globalThis.PlexiAPI;
        delete globalThis.window;
        delete globalThis.document;
    }
});
