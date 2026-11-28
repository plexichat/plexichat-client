// WCAG 1.3.5 (Identify Input Purpose) regression: the legacy settings-profile
// module drives the same shared #edit-input as settings/profile/edit.js, but
// never set an autocomplete token. Password managers therefore saw a bare
// field when editing a username, email, new password or 2FA password.
//
// Plain-stub test: runs the function against tiny fake nodes and asserts
// scalar attributes/values only. No happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(
    new URL('../../src/js/modules/settings/settings-profile.js', import.meta.url),
    'utf8',
);
const start = SRC.indexOf('function showEditModal(field) {');
const end = SRC.indexOf('\nfunction showPasswordModal()', start);
assert.ok(start !== -1 && end > start, 'expected showEditModal source');
const FN = SRC.slice(start, end);

function stubInput(id) {
    return {
        id,
        dataset: {},
        attrs: {},
        type: '',
        value: '',
        classList: { add() {}, remove() {} },
        setAttribute(key, value) { this.attrs[key] = String(value); },
        getAttribute(key) { return Object.hasOwn(this.attrs, key) ? this.attrs[key] : null; },
        focus() { this.focused = true; },
    };
}

function run(field) {
    const input = stubInput('edit-input');
    const currentPassword = stubInput('current-password');
    const title = { textContent: '' };
    const label = { textContent: '' };
    const passwordGroup = { hidden: false, classList: {} };
    passwordGroup.classList.add = (token) => { if (token === 'hidden') passwordGroup.hidden = true; };
    passwordGroup.classList.remove = (token) => { if (token === 'hidden') passwordGroup.hidden = false; };
    const modal = { hidden: true, classList: {} };
    modal.classList.remove = (token) => { if (token === 'hidden') modal.hidden = false; };
    const nodes = {
        'edit-modal': modal,
        'edit-modal-title': title,
        'edit-label': label,
        'edit-input': input,
        'password-confirm-group': passwordGroup,
        'current-password': currentPassword,
    };
    const ctx = {
        document: { getElementById: (id) => nodes[id] ?? null },
        currentUser: { username: 'ada', email: 'ada@example.com' },
        clearEditError() {},
    };
    vm.runInNewContext(`${FN}\nthis.__showEditModal = showEditModal;`, ctx);
    ctx.__showEditModal(field);
    return { input, title, label, passwordGroup, modal };
}

test('each shared edit-modal field gets its WCAG 1.3.5 autocomplete token', () => {
    const cases = [
        ['username', 'username'],
        ['email', 'email'],
        ['password', 'new-password'],
        ['2fa-password', 'current-password'],
    ];
    for (const [field, token] of cases) {
        const { input } = run(field);
        assert.equal(input.dataset.field, field);
        assert.equal(
            input.getAttribute('autocomplete'), token,
            `the ${field} edit must expose autocomplete="${token}"`,
        );
    }
});

test('the token tracks the field while appearance and behaviour stay put', () => {
    const username = run('username');
    assert.equal(username.input.type, 'text');
    assert.equal(username.input.value, 'ada');
    assert.equal(username.label.textContent, 'New Username');
    assert.equal(username.passwordGroup.hidden, true);
    assert.equal(username.modal.hidden, false);

    const email = run('email');
    assert.equal(email.input.type, 'email');
    assert.equal(email.input.value, 'ada@example.com');
    assert.equal(email.label.textContent, 'New Email');
    assert.equal(email.passwordGroup.hidden, true);

    const password = run('password');
    assert.equal(password.input.type, 'password');
    assert.equal(password.input.value, '');
    assert.equal(password.label.textContent, 'New Password');
    assert.equal(password.passwordGroup.hidden, false);

    const twofa = run('2fa-password');
    assert.equal(twofa.input.type, 'password');
    assert.equal(twofa.label.textContent, 'Enter your password to continue');
    assert.equal(twofa.passwordGroup.hidden, true);
});
