// Regression: the notifications dropdown (#notification-dropdown) is a
// bell-toggled panel with the same open/close shape as the artifacts pane
// and the thread drawer, but it never registered with the shared
// history-dismiss guard (ui/history-dismiss.js). With the dropdown open,
// browser/Android Back therefore replayed the channel entry underneath
// it instead of closing the panel -- the same defect the artifacts-pane
// fix (62c399a3), the threads-pane registration (01ae57a9) and the
// settings-drawer fix (af71dbab) already solved for their panels. Every
// reveal now arms the guard (bell click registers; Back runs the shared
// closeDropdown, which restores focus to the bell like Escape) and every
// close path unregisters: bell re-click / outside click / Escape through
// closeDropdown, and the notification-row navigation path, which hides
// the dropdown directly instead of going through closeDropdown.
//
// Exercised against happy-dom's real history stack (pushState/back fire
// popstate); scalar/attribute assertions only. The row-navigation close
// is pinned at the source level because driving it behaviorally needs a
// full channel-navigation fixture; the bell/Back/UI-close paths are
// exercised end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 30); });

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

globalThis.AppState = { unreadCounts: {}, currentUser: { id: 'user-back' }, currentChannel: { id: 'chan-back' } };
window.AppState = globalThis.AppState;
globalThis.updateTotalUnreadBadge = () => {};
globalThis.showToast = () => {};

document.body.innerHTML =
    '<div class="notification-bell">' +
    '<button id="notifications-btn" aria-haspopup="true" aria-expanded="false">Bell</button>' +
    '<div id="notification-dropdown" class="notification-dropdown hidden">' +
    '<div class="notification-header"><h2>Notifications</h2>' +
    '<button id="mark-all-read-btn">Mark All Read</button></div>' +
    '<div id="notification-list" class="notification-list" role="region" aria-label="Notifications" tabindex="0"></div>' +
    '</div></div>';

// Mirror the shell popstate listener (app/listeners-shell.js): ask the
// shared guard first, and record which side of the guard each pop fell on.
let handledPops = 0;
let replayedPops = 0;
window.addEventListener('popstate', (e) => {
    if (handleHistoryPop(e)) handledPops += 1;
    else replayedPops += 1;
});

const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
await import('../../src/js/notifications.js');
const manager = window.NotificationManager;
manager.browserEnabled = false; // no OS-permission prompt in the fixture
manager.setupUI();

const dropdown = () => document.getElementById('notification-dropdown');
const bell = () => document.getElementById('notifications-btn');

function clickBell() {
    bell().dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('Back closes the notifications dropdown instead of navigating underneath it', async () => {
    bell().focus();
    clickBell();
    assert.equal(dropdown().classList.contains('hidden'), false, 'dropdown open after bell click');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the dropdown pushes one marker history entry');
    assert.equal(bell().getAttribute('aria-expanded'), 'true', 'bell reports expanded while open');

    window.history.back();
    await tick();

    assert.equal(dropdown().classList.contains('hidden'), true, 'Back closed the dropdown');
    assert.equal(bell().getAttribute('aria-expanded'), 'false', 'bell reports collapsed after Back close');
    assert.equal(document.activeElement === bell(), true, 'Back restored focus to the bell');
    assert.equal(handledPops, 1, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 0, 'no navigation replayed underneath the dropdown');
});

test('bell re-click unregisters and its marker cleanup pop replays nothing', async () => {
    clickBell();
    assert.equal(dropdown().classList.contains('hidden'), false, 'dropdown reopened');

    clickBell();
    assert.equal(dropdown().classList.contains('hidden'), true, 'second bell click closes the dropdown');
    assert.equal(bell().getAttribute('aria-expanded'), 'false', 'bell reports collapsed after UI close');
    await tick();
    assert.equal(handledPops, 2, 'the marker cleanup pop after UI close was consumed by the guard');
    assert.equal(replayedPops, 0, 'the cleanup pop did not replay navigation');

    // Guard spent: an ordinary Back now falls through to navigation again.
    window.history.pushState({ channel: 'chan-back' }, '', '?channel=chan-back');
    window.history.back();
    await tick();
    assert.equal(replayedPops, 1, 'ordinary Back (dropdown closed) still replays navigation');
    assert.equal(dropdown().classList.contains('hidden'), true, 'dropdown stays closed');
});

test('Escape close unregisters the dropdown Back guard', async () => {
    clickBell();
    assert.equal(dropdown().classList.contains('hidden'), false, 'dropdown reopened');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(dropdown().classList.contains('hidden'), true, 'Escape closes the dropdown');
    assert.equal(bell().getAttribute('aria-expanded'), 'false', 'bell reports collapsed after Escape');
    await tick();
    assert.equal(handledPops, 3, 'the marker cleanup pop after Escape was consumed by the guard');
    assert.equal(replayedPops, 1, 'no further navigation replayed');
});

test('notification-row navigation close unregisters the Back guard', () => {
    const src = readFileSync(new URL('../../src/js/notifications.js', import.meta.url), 'utf8');
    const rowClose = src.slice(src.indexOf('if (this._navigateFromNotification(notif))'));
    assert.notEqual(rowClose.indexOf("unregisterHistoryDismiss('notification-dropdown')"), -1,
        'row-navigation close drops the history guard instead of bypassing closeDropdown');
    assert.match(src, /registerHistoryDismiss\('notification-dropdown', \(\) => closeDropdown\(true\)\)/,
        'bell reveal registers the Back guard with the shared close path');
});
