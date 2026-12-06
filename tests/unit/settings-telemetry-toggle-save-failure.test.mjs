// Regression: the telemetry opt-in toggle toasted success and stayed checked
// even when the preference could not be stored (blocked storage / quota), so
// the user believed the choice was saved while it silently reset on the next
// load. The other privacy toggles in the same module already revert on a
// refused write; this one must too, and must not switch telemetry on for a
// choice it could not persist.
//
// Plain scalar/boolean assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// The settings modules touch `window` / `document` / `localStorage`, so install
// a DOM before importing them.
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;

const { setupTelemetrySettings } = await import('../../src/js/settings/privacy/toggles.js');

function mountToggle() {
    document.body.innerHTML = '<input type="checkbox" id="send-telemetry">';
    const toggle = document.getElementById('send-telemetry');
    const toasts = [];
    win.showToast = (message, type) => toasts.push({ message, type });
    return { toggle, toasts };
}

test('a telemetry preference that cannot be stored is reverted, not reported as saved', () => {
    const { toggle, toasts } = mountToggle();
    const telemetryCalls = [];
    globalThis.PlexiTelemetry = { setEnabled: (value) => telemetryCalls.push(value) };

    setupTelemetrySettings();
    assert.equal(toggle.checked, false, 'opt-in starts off when nothing is stored');

    const realStorage = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: () => null,
        setItem() { throw new Error('storage blocked'); },
        removeItem() {},
    };
    try {
        toggle.checked = true;
        toggle.dispatchEvent(new win.Event('change', { bubbles: true }));
    } finally {
        globalThis.localStorage = realStorage;
        delete globalThis.PlexiTelemetry;
    }

    assert.equal(toggle.checked, false, 'the toggle reverts to the stored value');
    assert.equal(telemetryCalls.length, 0, 'telemetry is not enabled for an unsaved choice');
    assert.ok(toasts.some((t) => t.type === 'error'), 'the failure is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});

test('a storable telemetry preference still toggles and reports success', () => {
    const { toggle, toasts } = mountToggle();
    const telemetryCalls = [];
    globalThis.PlexiTelemetry = { setEnabled: (value) => telemetryCalls.push(value) };

    setupTelemetrySettings();
    toggle.checked = true;
    toggle.dispatchEvent(new win.Event('change', { bubbles: true }));

    assert.equal(toggle.checked, true);
    assert.equal(win.localStorage.getItem('plexichat-telemetry-enabled'), 'true');
    assert.deepEqual(telemetryCalls, [true]);
    assert.ok(
        toasts.some((t) => t.type === 'success' && /Telemetry enabled/.test(t.message)),
        'the saved choice reports success',
    );

    delete globalThis.PlexiTelemetry;
    win.localStorage.removeItem('plexichat-telemetry-enabled');
});
