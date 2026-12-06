// A11y regression (WCAG 3.3.1 / 4.1.2): the Create/Edit Role form in
// modules/servers/parts/server-roles.js shows a visible "Role name is required"
// error in #role-error, but the offending #role-name input was never flagged
// with aria-invalid and never referenced the error element via aria-describedby.
// A screen-reader user was told neither that the field was invalid nor why.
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
const { openCreateRoleModal, openEditRoleModal } = await import(
    '../../src/js/modules/servers/parts/server-roles.js?role-name-error-aria'
);

function submitRoleForm() {
    const form = document.getElementById('role-form');
    assert.ok(form, 'the role form is rendered');
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
}

/** Scalar snapshot of the name field's ARIA/error state. */
function fieldState() {
    const name = document.getElementById('role-name');
    const error = document.getElementById('role-error');
    const describedBy = name.getAttribute('aria-describedby') || '';
    const resolved = describedBy.split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    return {
        invalid: name.getAttribute('aria-invalid') === 'true',
        describedBy,
        errorAssociated: resolved.includes(error),
        errorText: error.textContent.trim(),
    };
}

test('empty role name: field is flagged invalid and its visible error is associated', () => {
    installGlobals();
    document.body.innerHTML = '';
    openCreateRoleModal('srv-a');
    const name = document.getElementById('role-name');
    assert.ok(name, 'role name input is rendered');
    name.value = '   '; // empty after the handler trims it

    submitRoleForm();

    const state = fieldState();
    assert.equal(state.errorText, 'Role name is required', 'the visible error message is shown');
    assert.equal(state.invalid, true, 'the name field must be flagged aria-invalid=true');
    assert.equal(state.describedBy.length > 0, true,
        'the name field must reference its error via aria-describedby');
    assert.equal(state.errorAssociated, true,
        'aria-describedby must resolve to the element holding the visible error');
});

test('reopening the create-role modal clears the invalid state', () => {
    installGlobals();
    document.body.innerHTML = '';
    openCreateRoleModal('srv-a');
    document.getElementById('role-name').value = '';
    submitRoleForm();
    assert.equal(fieldState().invalid, true, 'precondition: submit flagged the field invalid');

    openCreateRoleModal('srv-a'); // reset path reuses the same modal
    const reset = fieldState();
    assert.equal(reset.invalid, false, 'aria-invalid must be cleared on reset');
    assert.equal(reset.errorText, '', 'the visible error must be cleared on reset');
});

test('reopening the edit-role modal clears the invalid state', () => {
    installGlobals();
    document.body.innerHTML = '';
    const role = { id: 'r1', name: 'Moderator', permissions: {} };
    openEditRoleModal('srv-a', role);
    document.getElementById('role-name').value = '';
    submitRoleForm();
    assert.equal(fieldState().invalid, true, 'precondition: submit flagged the field invalid');

    openEditRoleModal('srv-a', role); // reset path reuses the same modal
    const reset = fieldState();
    assert.equal(reset.invalid, false, 'aria-invalid must be cleared on reset');
    assert.equal(reset.errorText, '', 'the visible error must be cleared on reset');
});
