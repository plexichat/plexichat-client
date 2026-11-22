import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// notifications.js is loaded as a module, but its old renderer read the
// escaping helpers from the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges at render time. Those bridges are installed
// by the UI barrel with plain assignments, so any other script (or DOM
// clobbering) could replace them with identity functions and turn the
// innerHTML notification feed into a stored-XSS sink for server-controlled
// ids, titles and previews. Clobber them here *before* rendering to prove the
// module now escapes through its statically imported helpers instead.

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const identity = (value) => String(value ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
globalThis.escapeHtml = identity;
globalThis.escapeAttribute = identity;
globalThis.formatTimestamp = () => 'just now';
globalThis.renderAvatar = () => {};
window.renderAvatar = () => {};
globalThis.updateTotalUnreadBadge = () => {};

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;

function notificationList() {
    let list = document.getElementById('notification-list');
    if (!list) {
        list = document.createElement('div');
        list.id = 'notification-list';
        document.body.appendChild(list);
    }
    return list;
}

test('notification rendering stays escaped with clobbered window escape bridges', () => {
    assert.equal(window.escapeHtml, identity, 'bridge is genuinely clobbered (non-vacuous)');
    assert.equal(window.escapeAttribute, identity, 'bridge is genuinely clobbered (non-vacuous)');

    manager._initialized = true; // keep DOMContentLoaded init() out of the fixture
    manager.browserEnabled = false;
    const evilId = 'srv-1"><img src=x onerror="window.__pwnedId=1">';
    manager.notifications = [{
        id: evilId,
        title: '<img src=x onerror="window.__pwnedTitle=1">',
        content_preview: '<script>window.__pwnedPreview=1</script>',
        created_at: 1700000000000,
        read: false,
    }];

    const list = notificationList();
    list.innerHTML = '';
    manager.renderNotifications();

    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img> from the id or title');
    assert.equal(list.querySelectorAll('script').length, 0, 'no injected <script> from the preview');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no attribute breakout');
    assert.equal(window.__pwnedId, undefined);
    assert.equal(window.__pwnedTitle, undefined);
    assert.equal(window.__pwnedPreview, undefined);

    const item = list.querySelector('.notification-item');
    assert.ok(item, 'the legitimate notification item still renders');
    assert.equal(item.dataset.id, evilId, 'the raw id still round-trips for click handling');
    assert.match(
        item.querySelector('.notification-title').textContent,
        /<img/,
        'the title survives as literal text, not markup',
    );
    assert.match(list.innerHTML, /&quot;/, 'the quote-breaking id is entity-encoded');
});
