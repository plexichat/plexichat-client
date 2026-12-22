// A11y regression (WCAG 3.3.1 / 1.3.1): the Create/Edit Role form flags
// #role-name with aria-invalid and associates #role-error via
// aria-describedby, but a failed submit left focus on whatever control was
// active (the dialog's close button on open) and the invalid state/error copy
// survived until the dialog was reopened. A keyboard or screen-reader user was
// never sent to the field to fix, and a corrected name kept reading as invalid.
//
// Scalar/boolean assertions on the rendered ARIA state -- no DOM deep-diff.
// These must fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });

// server-roles.js resolves the bare `document`/`window` globals at call time.
// Rebind them at the start of every test so a sibling test file sharing this
// process cannot leave them pointing at another realm.
function installGlobals() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.Event = win.Event;
    globalThis.showElementLoading = () => {};
    win.showElementLoading = globalThis.showElementLoading;
    globalThis.AppState = win.AppState = {
        currentUser: { id: 'user-a' },
        currentServer: { id: 'srv-a' },
        roles: {},
    };
}

// permissions.js (a transitive import) touches bare `window` at module load.
installGlobals();
const { openCreateRoleModal } = await import(
    '../../src/js/modules/servers/parts/server-roles.js?role-name-error-focus-clear'
);

function submitRoleForm() {
    const form = document.getElementById('role-form');
    assert.ok(form, 'the role form is rendered');
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
}

test('an empty role name moves focus to the invalid field', () => {
    installGlobals();
    document.body.innerHTML = '';
    openCreateRoleModal('srv-a');
    const name = document.getElementById('role-name');
    assert.ok(name, 'role name input is rendered');
    // Compare ids, never the DOM nodes themselves: a failing strictEqual on
    // happy-dom elements makes assert inspect the whole circular tree and OOM.
    assert.notEqual(document.activeElement?.id, 'role-name',
        'precondition: opening the dialog does not already focus the name field');
    name.value = '   '; // empty after the handler trims it

    submitRoleForm();

    assert.equal(
        document.getElementById('role-error').textContent.trim(),
        'Role name is required',
        'the visible error message is shown',
    );
    assert.equal(document.activeElement?.id, 'role-name',
        'focus must move to the first invalid field on submit');
});

test('editing the flagged role name clears aria-invalid and the error copy', () => {
    installGlobals();
    document.body.innerHTML = '';
    openCreateRoleModal('srv-a');
    const name = document.getElementById('role-name');
    name.value = '';
    submitRoleForm();
    assert.equal(name.getAttribute('aria-invalid'), 'true',
        'precondition: submit flagged the field invalid');

    name.value = 'Moderator';
    name.dispatchEvent(new win.Event('input', { bubbles: true }));

    assert.equal(name.getAttribute('aria-invalid'), null,
        'aria-invalid must be removed on correction');
    assert.equal(document.getElementById('role-error').textContent, '',
        'the inline error must clear on correction');
});
