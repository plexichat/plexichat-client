// Bounded regression: the "Desktop notifications" switch on Settings >
// Notifications was rendered from the stored preference alone. With a browser
// that had already blocked notifications (or had no Notification API at all)
// the switch still read "on", while showBrowserNotification() refuses to
// create an overlay unless permission is 'granted' -- so the UI claimed a
// capability that could never fire. The change handler already refused to
// report success for a blocked browser, but the initial state and the
// unsupported-browser path still lied.
//
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const { setupTheme } = await import('../../src/js/settings/appearance/index.js');

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

// Re-render the notifications controls with a given browser state. setupTheme()
// reads the live globals, so each case can install its own permission stub.
function mount({ permission, stored } = {}) {
    win.localStorage.clear();
    if (stored !== undefined) win.localStorage.setItem('plexichat-browser-notif', stored);
    if (permission === undefined) {
        delete win.Notification;
    } else {
        win.Notification = {
            permission,
            requestPermission: async () => {
                throw new Error('must not prompt when the browser state already decides');
            },
        };
    }
    const toasts = [];
    win.showToast = (message, type) => toasts.push({ message, type });
    win.document.body.innerHTML = `
        <input type="checkbox" role="switch" id="desktop-notifications" checked>
        <p class="setting-description" id="desktop-notifications-hint">Show browser notifications for new messages.</p>
    `;
    setupTheme();
    return {
        toasts,
        input: win.document.getElementById('desktop-notifications'),
        hint: win.document.getElementById('desktop-notifications-hint'),
    };
}

test('a browser that blocked notifications renders the switch off and disabled', () => {
    const { input, hint } = mount({ permission: 'denied', stored: 'true' });
    assert.equal(input.checked, false, 'the switch does not claim notifications are on');
    assert.equal(input.disabled, true, 'the switch cannot be turned on until the browser allows it');
    assert.match(hint.textContent, /blocked by your browser/, 'the hint explains the blocked state');
    // The preference is preserved: unblocking the browser restores the choice.
    assert.equal(win.localStorage.getItem('plexichat-browser-notif'), 'true');
});

test('a browser without the Notification API renders the switch off and disabled', () => {
    const { input, hint } = mount({ stored: 'true' });
    assert.equal(input.checked, false);
    assert.equal(input.disabled, true);
    assert.match(hint.textContent, /not supported by this browser/);
});

test('turning the switch on without the Notification API reports an error, not success', async () => {
    const { input, toasts } = mount({ stored: 'false' });
    input.checked = true;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
    await tick();

    assert.equal(input.checked, false, 'the switch returns to off');
    assert.equal(win.localStorage.getItem('plexichat-browser-notif'), 'false', 'nothing is stored as enabled');
    assert.equal(
        toasts.some((t) => t.type === 'error' && /not supported/.test(t.message)),
        true,
        'the failure is explained',
    );
    assert.equal(toasts.some((t) => t.type === 'success'), false, 'no success is claimed');
});

test('granted permission keeps the switch usable and persists the change', async () => {
    const { input, toasts } = mount({ permission: 'granted', stored: 'false' });
    assert.equal(input.checked, false);
    assert.equal(input.disabled, false, 'a granted browser leaves the switch interactive');

    input.checked = true;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
    await tick();

    assert.equal(win.localStorage.getItem('plexichat-browser-notif'), 'true');
    assert.equal(toasts.some((t) => t.type === 'success'), true, 'the real outcome is confirmed');
});
