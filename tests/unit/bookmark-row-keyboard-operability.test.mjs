// A11y: the bookmark row is the trigger that jumps to a bookmarked message,
// but it used to be a plain <div> wired only through a delegated `click`
// handler — keyboard and screen-reader users had no way to activate it. The
// row is now a labelled button in the Tab order, and Enter / Space run through
// the *same* delegated click path, so navigation (channel switch + scroll) and
// focus restoration are identical to the pointer path. Assertions are scalar
// (attribute strings, captured ids, focus identity) — no DOM deep diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const JS_PATH = new URL('../../src/js/features/bookmarks.js', import.meta.url);

test('bookmark row is a labelled keyboard button in the Tab order', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/<div class="feature-list-item"[^>]*>/s);
    assert.ok(match, 'the bookmark row template must be rendered');
    const tag = match[0];
    assert.match(tag, /\brole="button"/, 'row exposes button semantics');
    assert.match(tag, /\btabindex="0"/, 'row is a keyboard tab stop');
    assert.match(tag, /\baria-label="[^"]+"/, 'row has an accessible name');
});

test('Enter and Space drive the same navigation and focus restoration as a click', async () => {
    const window = new Window({ url: 'https://localhost/' });
    globalThis.window = window;
    globalThis.document = window.document;

    const switched = [];
    const scrolled = [];
    window.escapeHtml = (s) => String(s ?? '');
    window.escapeAttribute = (s) => String(s ?? '');
    window.showToast = () => {};
    window.selectChannel = async (id) => { switched.push(String(id)); };
    window.scrollToMessage = (id) => { scrolled.push(String(id)); };

    globalThis.AppState = { currentChannel: { id: 99 } };
    globalThis.PlexiAPI = {
        listBookmarks: async () => ({ bookmarks: [{
            id: '7001', message_id: '4242', conversation_id: '555',
            label: 'a bookmark', message_content: 'hi', created_at: 1718452800000,
        }] }),
    };

    const { showBookmarksModal } = await import('../../src/js/features/bookmarks.js');

    // The opener stays focused; closeModal() must return focus here after the
    // keyboard activation dismisses the dialog.
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    for (const key of ['Enter', ' ']) {
        switched.length = 0;
        scrolled.length = 0;
        await showBookmarksModal();
        const row = document.querySelector('.feature-list-item[data-bookmark-id]');
        assert.ok(row, 'the bookmark renders a row');
        row.focus();
        row.dispatchEvent(new window.KeyboardEvent('keydown', {
            key, bubbles: true, cancelable: true,
        }));
        await new Promise((resolve) => { setTimeout(resolve, 20); });

        assert.deepEqual(switched, ['555'], `${key} switches to the bookmark channel`);
        assert.deepEqual(scrolled, ['4242'], `${key} scrolls to the bookmarked message`);
        assert.equal(document.activeElement, opener,
            `${key} restores focus to the opener after the modal closes`);
    }

    delete globalThis.AppState;
    delete globalThis.PlexiAPI;
});
