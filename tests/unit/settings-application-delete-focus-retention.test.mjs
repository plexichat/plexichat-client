// Regression: deleting an application settles by rebuilding
// #applications-list via loadApplications() (innerHTML swap), which detaches
// the clicked Delete button. Unlike the server bot remove / request-review
// actions (refocusBotAction in server-extras.js), deleteApplication recorded
// neither focus nor slot, so a keyboard user activating Delete was dumped on
// <body> even when further application cards remained. Focus must move to
// the Delete button of the card that slides into the deleted slot (scanning
// forward, then backward), falling back to the list container only when no
// card remains, and must not be stolen when the button never held focus.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.confirm = () => true;
win.confirm = globalThis.confirm;

win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
win.showToast = () => {};
win.copyToClipboard = () => {};

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const INITIAL = () => [
    { id: 'app-1', name: 'App One' },
    { id: 'app-2', name: 'App Two' },
];

let apps = INITIAL();
PlexiAPI.getMyApplications = () => Promise.resolve(apps.map((a) => ({ ...a })));
PlexiAPI.deleteApplication = (appId) => {
    apps = apps.filter((a) => String(a.id) !== String(appId));
    return Promise.resolve({});
};

const { loadApplications } = await import('../../src/js/settings/applications/index.js');

const settle = () => new Promise((r) => setImmediate(r));

async function setup() {
    document.body.innerHTML =
        '<button type="button" id="outside-btn">Outside</button>' +
        '<div id="applications-list"></div>';
    apps = INITIAL();
    await loadApplications();
    return document.querySelectorAll('#applications-list .delete-app-btn');
}

test('deleting the focused application moves focus to the next card delete button', async () => {
    const buttons = await setup();
    assert.equal(buttons.length, 2, 'two delete buttons render');

    buttons[0].focus();
    assert.equal(document.activeElement === buttons[0], true, 'first delete button focused before deletion');

    buttons[0].click();
    await settle();
    await settle();
    await settle();

    const remaining = document.querySelectorAll('#applications-list .delete-app-btn');
    assert.equal(remaining.length, 1, 'one application remains after deletion');
    assert.equal(document.querySelectorAll('#applications-list .application-card').length, 1,
        'one application card remains');
    assert.equal(document.activeElement === remaining[0], true,
        'focus moved to the remaining delete button instead of <body>');
});

test('deleting the last focused application falls back to the list container', async () => {
    document.body.innerHTML =
        '<button type="button" id="outside-btn">Outside</button>' +
        '<div id="applications-list"></div>';
    apps = INITIAL().slice(0, 1);
    await loadApplications();

    const only = document.querySelector('#applications-list .delete-app-btn');
    assert.equal(only === null, false, 'one delete button renders');
    only.focus();
    assert.equal(document.activeElement === only, true, 'only delete button focused before deletion');

    only.click();
    await settle();
    await settle();
    await settle();

    const list = document.getElementById('applications-list');
    assert.equal(document.querySelectorAll('#applications-list .application-card').length, 0,
        'no application cards remain');
    assert.equal(document.activeElement === list, true,
        'focus fell back to the list container instead of <body>');
    assert.equal(list.getAttribute('tabindex'), '-1', 'list is a focus stop');
});

test('deleting an unfocused application does not steal focus', async () => {
    const buttons = await setup();
    const outside = document.getElementById('outside-btn');
    outside.focus();
    assert.equal(document.activeElement === outside, true, 'outside button focused before deletion');

    buttons[0].click();
    await settle();
    await settle();
    await settle();

    assert.equal(document.querySelectorAll('#applications-list .delete-app-btn').length, 1,
        'one application remains after deletion');
    assert.equal(document.activeElement === outside, true,
        'focus stayed on the unrelated control; deletion did not steal it');
});
