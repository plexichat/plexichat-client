/**
 * Usability regression: rebuilding #notification-list dropped its scrollTop.
 *
 * renderNotifications() replaces the list's innerHTML whenever the mounted
 * window actually changes (a new arrival, a mark-read, mark-all-read). In a
 * browser that resets the scroll container to the top, so a reader who had
 * scrolled down was yanked back on every real feed change. The renderer now
 * captures and restores the offset around the rebuild.
 *
 * Plain stubs + scalar/boolean assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const list = {
    _html: '',
    childElementCount: 0,
    scrollTop: 0,
    get innerHTML() { return this._html; },
    set innerHTML(html) {
        this._html = String(html);
        // Emulate the browser: replacing every child drops the scroll offset.
        this.scrollTop = 0;
        this.childElementCount = (this._html.match(/class="notification-item/g) || []).length;
    },
    querySelectorAll(selector) {
        if (selector !== '.notification-item') return [];
        return Array.from({ length: this.childElementCount }, () => ({ addEventListener() {} }));
    },
};

globalThis.document = {
    getElementById(id) { return id === 'notification-list' ? list : null; },
    querySelectorAll() { return []; },
    addEventListener() {},
};
globalThis.window = {
    PLEXICHAT_NOTIFICATIONS_READY: true,
    AppState: { currentUser: { id: 'scroll-test-user' } },
    addEventListener() {},
};
globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.formatTimestamp = () => 'just now';
globalThis.updateTotalUnreadBadge = () => {};
globalThis.renderAvatar = () => {};
globalThis.Notification = class {};

await import('../../src/js/notifications.js');
const manager = globalThis.window.NotificationManager;
manager.browserEnabled = false;

function note(id, title, read = false) {
    return {
        id, title, read,
        content_preview: `${title} preview`,
        sender_id: `${id}-sender`,
        created_at: 1718452800000 + Number(id.replace(/\D/g, '') || 0),
        server: true,
    };
}

function render(notes) {
    manager.notifications = notes;
    manager.renderNotifications();
}

test('a new notification keeps the reader scroll position', () => {
    list.innerHTML = '';
    delete list._notificationRenderKey;
    list.scrollTop = 0;

    render([note('n1', 'One'), note('n2', 'Two')]);
    assert.equal(list.childElementCount, 2, 'rows mounted');

    list.scrollTop = 120;
    render([note('n0', 'Zero'), note('n1', 'One'), note('n2', 'Two')]);

    assert.equal(list.scrollTop, 120, 'the rebuilt list keeps the previous scroll offset');
});

test('a mark-read re-render keeps the reader scroll position', () => {
    list.innerHTML = '';
    delete list._notificationRenderKey;
    list.scrollTop = 0;

    render([note('m1', 'One'), note('m2', 'Two')]);
    list.scrollTop = 90;

    render([note('m1', 'One', true), note('m2', 'Two')]);

    assert.equal(list.scrollTop, 90, 'flipping read state does not jump the feed to the top');
});

test('identical re-renders still avoid the rebuild entirely', () => {
    list.innerHTML = '';
    delete list._notificationRenderKey;
    list.scrollTop = 0;

    render([note('s1', 'One')]);
    list.scrollTop = 60;
    render([note('s1', 'One')]);

    assert.equal(list.scrollTop, 60, 'deduped renders never touch the list');
    assert.equal(list.childElementCount, 1);
});
