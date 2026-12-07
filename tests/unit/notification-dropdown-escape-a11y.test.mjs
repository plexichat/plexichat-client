// A11Y (WCAG 2.1.2 / 4.1.2): the notifications bell opens an ARIA-driven
// dropdown (aria-haspopup/aria-expanded) containing actionable rows. The panel
// had no Escape handling at all: keyboard users could open it but could not
// dismiss it or get focus back to the trigger. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { currentUser: { id: 'u1' } };
win.AppState = globalThis.AppState;
globalThis.showToast = () => {};
win.showToast = globalThis.showToast;
// Suppress the module's DOMContentLoaded auto-init so UI handlers bind only to
// the fixture markup below (setupUI() is invoked explicitly).
win.PLEXICHAT_NOTIFICATIONS_READY = true;

await import('../../src/js/notifications.js');
const manager = win.NotificationManager;
assert.ok(manager, 'NotificationManager singleton installed');
manager.browserEnabled = false;

document.body.innerHTML = `
  <div class="notification-bell">
    <button id="notifications-btn" type="button" aria-haspopup="true" aria-expanded="false">bell</button>
    <div id="notification-dropdown" class="notification-dropdown hidden">
      <div class="notification-header">
        <button id="mark-all-read-btn" type="button">Mark All Read</button>
      </div>
      <div id="notification-list" class="notification-list"></div>
    </div>
  </div>
`;

manager.setupUI();

const btn = document.getElementById('notifications-btn');
const dropdown = document.getElementById('notification-dropdown');
const markAll = document.getElementById('mark-all-read-btn');

const click = (el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
const key = (k) => new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });

function reset() {
    dropdown.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
}

test('notifications dropdown starts closed and opens from the bell trigger', () => {
    reset();
    assert.equal(dropdown.classList.contains('hidden'), true);
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    click(btn);
    assert.equal(dropdown.classList.contains('hidden'), false, 'panel visible after trigger click');
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
});

test('Escape closes the dropdown and restores focus to the bell trigger', () => {
    reset();
    click(btn);
    btn.focus();
    assert.equal(document.activeElement === btn, true, 'trigger focused before Escape');
    const evt = key('Escape');
    document.dispatchEvent(evt);
    assert.equal(evt.defaultPrevented, true, 'Escape default prevented');
    assert.equal(dropdown.classList.contains('hidden'), true, 'Escape hides the panel');
    assert.equal(btn.getAttribute('aria-expanded'), 'false', 'aria-expanded reset');
    assert.equal(document.activeElement === btn, true, 'focus returned to trigger');
});

test('Escape works from inside the panel and across repeated open cycles', () => {
    reset();
    click(btn);
    markAll.focus();
    assert.equal(document.activeElement === markAll, true, 'focus inside the panel');
    document.dispatchEvent(key('Escape'));
    assert.equal(dropdown.classList.contains('hidden'), true, 'Escape closes with focus inside panel');
    assert.equal(document.activeElement === btn, true, 'focus restored from inside panel');
    click(btn);
    assert.equal(dropdown.classList.contains('hidden'), false, 'panel reopens');
    document.dispatchEvent(key('Escape'));
    assert.equal(dropdown.classList.contains('hidden'), true, 'Escape closes again');
});

test('non-Escape keys leave the open panel untouched', () => {
    reset();
    click(btn);
    document.dispatchEvent(key('ArrowDown'));
    assert.equal(dropdown.classList.contains('hidden'), false, 'other keys do not dismiss the panel');
    document.dispatchEvent(key('Escape'));
});
