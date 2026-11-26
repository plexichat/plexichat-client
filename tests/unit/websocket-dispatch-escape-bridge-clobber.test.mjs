// Regression: gateway DISPATCH payloads are server-controlled, and the
// MESSAGE_BOOKMARK_ADD / MESSAGE_DELETE handlers interpolated `label`,
// `message_content`, `message_id` and `data.id` into innerHTML / CSS selectors
// through *mutable* window bridges (`window.escapeHtml`,
// `window.escapeAttribute`, bare global `escapeCssSelector`). Those bridges
// are plain writable globals: any page script, or DOM clobbering via a named
// element such as `<a name="escapeHtml">`, can replace them with a no-op.
// Doing so turned the sinks below into stored XSS / selector injection fed by
// the gateway. The handlers now use the statically imported escapers from
// ui/sanitize.js. These tests render with the bridges deliberately clobbered
// (or absent), mirroring escape-bridge-guard.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// A real origin is required: the escapers do not need it here, but the
// gateway module and happy-dom's URL handling expect a document location.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = { currentUser: { id: 'user-1' }, currentChannel: { id: 'chan-1' } };
window.AppState = globalThis.AppState;
globalThis.updateUserPanel = () => {};
globalThis.formatUserStatus = (s) => s;

// MESSAGE_DELETE delegates to this global first; make it invoke the render
// callback so the selector-building path under test actually runs.
globalThis.handleMessageDelete = (data, opts) => {
    if (opts && typeof opts.onMessageDeleteRender === 'function') opts.onMessageDeleteRender(data);
};

const { handleGatewayDispatch } = await import('../../src/js/websocket-dispatch.js');

function clobberBridges() {
    // Simulate a page script / DOM clobbering replacing the mutable bridges
    // with identity functions (no escaping at all).
    window.escapeHtml = (v) => String(v ?? '');
    window.escapeAttribute = (v) => String(v ?? '');
    window.escapeCssSelector = (v) => String(v ?? '');
}

function removeBridges() {
    delete window.escapeHtml;
    delete window.escapeAttribute;
    delete window.escapeCssSelector;
}

function mountBookmarks() {
    document.body.innerHTML = `
        <div id="bookmarks-modal">
            <div id="bookmarks-list">
                <div class="feature-empty">No bookmarks yet.</div>
            </div>
        </div>
    `;
}

function bookmarkPayload(overrides = {}) {
    return {
        bookmark_id: 'bm-1',
        message_id: 'msg-1',
        label: '"><img src=x onerror=window.__pwned=1>',
        message_content: '<script>window.__pwned=1</script>',
        created_at: 0,
        ...overrides,
    };
}

test('bookmark label/content stay escaped with clobbered escape bridges', () => {
    clobberBridges();
    mountBookmarks();
    window.__pwned = undefined;

    handleGatewayDispatch({}, 'MESSAGE_BOOKMARK_ADD', bookmarkPayload());

    const list = document.getElementById('bookmarks-list');
    assert.equal(list.querySelectorAll('.feature-list-item').length, 1, 'bookmark row rendered');
    assert.equal(document.querySelector('img'), null, 'no img injected from label');
    assert.equal(document.querySelector('script'), null, 'no script injected from content');
    assert.equal(window.__pwned, undefined, 'no handler executed');
    const title = list.querySelector('.feature-item-title');
    assert.match(title.innerHTML, /&lt;img/, 'markup is entity-encoded (not live)');
});

test('a quote-breaking message_id cannot escape the data-* attribute', () => {
    clobberBridges();
    mountBookmarks();

    handleGatewayDispatch({}, 'MESSAGE_BOOKMARK_ADD', bookmarkPayload({
        message_id: 'a" onmouseover="window.__pwned=1',
    }));

    const removeBtn = document.querySelector('.feature-item-remove');
    assert.ok(removeBtn, 'remove button rendered');
    assert.equal(removeBtn.getAttribute('onmouseover'), null, 'no attribute breakout');
    assert.match(removeBtn.outerHTML, /&quot;/);
    assert.equal(window.__pwned, undefined);
});

test('bookmark render works when the escape bridges are entirely absent', () => {
    removeBridges();
    mountBookmarks();

    // Previously `window.escapeHtml(...)` threw TypeError with no bridge
    // installed, aborting the live update. The static escaper must not depend
    // on the global existing.
    assert.doesNotThrow(() => {
        handleGatewayDispatch({}, 'MESSAGE_BOOKMARK_ADD', bookmarkPayload());
    });
    assert.equal(document.getElementById('bookmarks-list').querySelectorAll('.feature-list-item').length, 1);
});

test('MESSAGE_DELETE uses a static CSS escaper, not a clobbered bridge', () => {
    clobberBridges();
    // The clobbered bridge returns a fixed value that matches nothing. If the
    // handler still used window.escapeCssSelector, the target row would
    // survive; the statically imported escaper resolves the real id and
    // removes it.
    window.escapeCssSelector = () => 'definitely-not-a-real-id';
    document.body.innerHTML = `
        <div data-message-id="msg-to-delete"></div>
    `;

    handleGatewayDispatch({}, 'MESSAGE_DELETE', {
        channel_id: 'chan-1',
        id: 'msg-to-delete',
    });

    assert.equal(document.querySelector('[data-message-id="msg-to-delete"]'), null,
        'the target row was found and removed via the static escaper');
});
