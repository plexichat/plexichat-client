// Regression: the threads and bookmarks panels interpolate server-controlled
// strings into `innerHTML` templates through the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges installed by ui/index.js. Those bridges can
// be replaced with identity functions (DOM clobbering, a third-party script,
// or simply a load order where the UI barrel has not run), which turns every
// one of those templates into a stored-XSS sink. Both panels now escape with
// the statically imported helpers from ui/sanitize.js.
//
// These tests deliberately clobber the bridges before importing the modules,
// so any renderer that still reads them injects raw markup and fails.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const CHANNEL = 'chan-clobber-escape';
const THREAD_ID = '" onmouseover="alert(1)';
const IMG_PAYLOAD = '<img src=x onerror=alert(1)>';
const SVG_PAYLOAD = '<svg onload=alert(1)>';

// The tampered bridges: identity functions. Non-vacuous check below.
const clobbered = (v) => String(v ?? '');
window.escapeHtml = clobbered;
window.escapeAttribute = clobbered;
window.sanitizeUrl = clobbered;

globalThis.AppState = {
    currentChannel: { id: CHANNEL },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    listChannelThreads: async () => [{
        id: THREAD_ID,
        name: IMG_PAYLOAD,
        state: SVG_PAYLOAD,
        message_count: 3,
    }],
    getThread: async () => ({ name: 'thread detail' }),
    getThreadMessages: async () => [{
        author_username: IMG_PAYLOAD,
        content: SVG_PAYLOAD,
        created_at: 1718452800000,
    }],
    listBookmarks: async () => [{
        id: THREAD_ID,
        message_id: '" onmouseover="alert(2)',
        conversation_id: CHANNEL,
        label: IMG_PAYLOAD,
        message_content: SVG_PAYLOAD,
        created_at: 1718452800000,
    }],
    removeBookmark: async () => ({}),
    addBookmark: async () => ({}),
};
window.PlexiAPI = globalThis.PlexiAPI;

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const thread = await import('../../src/js/features/thread.js');
const bookmarks = await import('../../src/js/features/bookmarks.js');

test('the escape bridges are genuinely clobbered (non-vacuous)', () => {
    assert.equal(window.escapeHtml(IMG_PAYLOAD), IMG_PAYLOAD);
    assert.equal(window.escapeAttribute(IMG_PAYLOAD), IMG_PAYLOAD);
});

test('thread list escapes server fields with clobbered bridges', async () => {
    await thread.showThreadsPane();

    const pane = document.getElementById('threads-pane');
    assert.ok(pane, 'threads pane rendered');
    assert.equal(pane.querySelector('script'), null);
    assert.equal(pane.querySelector('img'), null, 'thread name did not become an img');
    assert.equal(pane.querySelector('svg'), null, 'thread state did not become an svg');

    const rows = pane.querySelectorAll('.thread-row');
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.equal(row.getAttribute('onmouseover'), null, 'thread id cannot break out of data-thread-id');
    assert.match(row.querySelector('.thread-name').textContent, /<img src=x/, 'name survives as literal text');
    assert.match(row.querySelector('.thread-meta').textContent, /<svg onload=/, 'state survives as literal text');
});

test('thread messages escape author and body with clobbered bridges', async () => {
    await thread.openThread('t-clobber');

    const drawer = document.getElementById('thread-drawer');
    assert.ok(drawer, 'thread drawer rendered');
    assert.equal(drawer.querySelector('img'), null, 'author did not become an img');
    assert.equal(drawer.querySelector('svg'), null, 'message body did not become an svg');

    const msg = drawer.querySelector('.thread-msg');
    assert.ok(msg, 'message row rendered');
    assert.match(msg.querySelector('.thread-msg-author').textContent, /<img src=x/, 'author survives as literal text');
    assert.match(msg.querySelector('.thread-msg-content').textContent, /<svg onload=/, 'body survives as literal text');
});

test('bookmark list escapes all server fields with clobbered bridges', async () => {
    await bookmarks.showBookmarksModal();

    const list = document.getElementById('bookmarks-list');
    assert.ok(list, 'bookmarks list rendered');
    assert.equal(list.querySelector('img'), null, 'bookmark label did not become an img');
    assert.equal(list.querySelector('svg'), null, 'bookmark preview did not become an svg');

    const row = list.querySelector('.feature-list-item');
    assert.ok(row, 'bookmark row rendered');
    assert.equal(row.getAttribute('onmouseover'), null, 'bookmark id cannot break out of data-bookmark-id');
    const remove = list.querySelector('.feature-item-remove');
    assert.equal(remove.getAttribute('onmouseover'), null, 'message id cannot break out of the remove button attribute');
    assert.match(list.querySelector('.feature-item-title').textContent, /<img src=x/, 'label survives as literal text');
    assert.match(list.querySelector('.feature-item-preview').textContent, /<svg onload=/, 'preview survives as literal text');
});

test('both panels use the static escapers, not the mutable window bridge', () => {
    for (const file of ['features/thread.js', 'features/bookmarks.js']) {
        const source = fs.readFileSync(new URL(`../../src/js/${file}`, import.meta.url), 'utf8');
        assert.match(source, /import \{ escapeAttribute, escapeHtml \} from ['"]\.\.\/ui\/sanitize\.js['"]/);
        assert.doesNotMatch(source, /window\.escapeHtml\s*\(/, `${file} must not call the mutable escapeHtml bridge`);
        assert.doesNotMatch(source, /window\.escapeAttribute\s*\(/, `${file} must not call the mutable escapeAttribute bridge`);
    }
});
