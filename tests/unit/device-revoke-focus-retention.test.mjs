// Regression: forgetting (revoking) a device re-renders the bounded device
// list via loadDevices(), which detaches the focused "Forget" button. Focus
// must move to the row that slid into the removed slot (or the last row), or
// to the list container when no devices remain -- never to <body>.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
window.showToast = () => {};
globalThis.showToast = window.showToast;

const { PlexiAPI } = await import('../../src/js/api.js');
const { loadDevices, revokeDevice } = await import('../../src/js/settings/sessions/devices.js');

const DEVICES = [
    { id: '1', name: 'laptop', device_type: 'desktop', trusted: true, first_seen_at: 1718452800000, last_seen_at: 1718452800001 },
    { id: '2', name: 'phone', device_type: 'mobile', trusted: false, first_seen_at: 1718452800002, last_seen_at: 1718452800003 },
];

let devices = [];
PlexiAPI.getDevices = async () => devices.map((d) => ({ ...d }));
PlexiAPI.revokeDevice = async (id) => {
    devices = devices.filter((d) => String(d.id) !== String(id));
    return {};
};

const settle = () => new Promise((r) => setImmediate(r));

function buttons() {
    return document.querySelectorAll('.revoke-device-btn');
}

function setup(list = DEVICES) {
    document.body.innerHTML = '<div id="devices-list"></div>';
    devices = list.map((d) => ({ ...d }));
}

test('forgetting the focused device moves focus to the remaining row, not <body>', async () => {
    setup();
    await loadDevices();
    assert.equal(buttons().length, 2, 'two forget buttons render');

    const first = buttons()[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'first forget button focused before removal');

    first.click();
    await settle();

    assert.equal(buttons().length, 1, 'one device remains after removal');
    const remaining = buttons()[0];
    assert.equal(document.activeElement === remaining, true,
        'focus moved to the remaining forget button instead of <body>');
});

test('forgetting the last focused device moves focus to the list container, not <body>', async () => {
    setup([DEVICES[0]]);
    await loadDevices();
    assert.equal(buttons().length, 1, 'one forget button renders');

    const only = buttons()[0];
    only.focus();
    assert.equal(document.activeElement === only, true, 'forget button focused before removal');

    only.click();
    await settle();

    const list = document.getElementById('devices-list');
    assert.equal(buttons().length, 0, 'no device rows remain');
    assert.equal(document.activeElement === list, true,
        'focus moved to the list container instead of <body>');
});
