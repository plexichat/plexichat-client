// UX regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the forced username change
// dialog reported "Username is required" (and rejected async updates) only in
// the assertive #forced-username-error node. The offending #new-forced-username
// control was never flagged aria-invalid, had no aria-describedby link to the
// visible message, and never received focus. The shared flagFieldError/
// clearFieldError helper now flags, links, announces, focuses and clears on
// correction. Scalar / boolean assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.showToast = () => {};

let updateResult = {};
globalThis.PlexiAPI = win.PlexiAPI = {
    updateMe: async () => updateResult,
    logout: async () => {},
};

const { showForceUsernameChangeModal } = await import('../../src/js/ui/modal.js?field-error-link');

function openDialog() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    document.body.innerHTML = '<button id="opener" type="button">Open</button>';
    document.getElementById('opener').focus();
    showForceUsernameChangeModal();
    return {
        input: document.getElementById('new-forced-username'),
        error: document.getElementById('forced-username-error'),
        submit: document.getElementById('btn-submit-forced-username'),
    };
}

function snapshot(input, error) {
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    return {
        text: error.textContent.trim(),
        role: error.getAttribute('role'),
        invalid: input.getAttribute('aria-invalid') === 'true',
        linked: ids.includes(error.id),
        focused: document.activeElement === input,
    };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('empty username flags, links, announces and focuses the offending field', () => {
    const { input, error, submit } = openDialog();
    input.value = '   ';
    submit.focus();
    submit.click();

    const s = snapshot(input, error);
    assert.match(s.text, /username is required/i, 'the specific reason stays visible');
    assert.equal(s.role, 'alert', 'the error announces itself');
    assert.equal(s.invalid, true, 'the offending control is flagged aria-invalid');
    assert.equal(s.linked, true, 'aria-describedby points at the visible error');
    assert.equal(s.focused, true, 'focus moves to the invalid control');
});

test('correcting the username clears the message and the aria wiring', () => {
    const { input, error, submit } = openDialog();
    input.value = '';
    submit.click();
    assert.equal(snapshot(input, error).invalid, true, 'precondition: field was flagged');

    input.value = 'new-name';
    input.dispatchEvent(new win.Event('input', { bubbles: true }));

    const cleared = snapshot(input, error);
    assert.equal(cleared.text, '', 'visible error cleared on correction');
    assert.equal(cleared.invalid, false, 'aria-invalid removed');
    assert.equal(cleared.linked, false, 'stale error link removed');
});

test('a rejected async update is linked to the field and keeps focus there', async () => {
    const { input, error, submit } = openDialog();
    updateResult = { error: { message: 'That username is taken' } };
    input.value = 'taken-name';
    submit.focus();
    submit.click();
    await tick();

    const s = snapshot(input, error);
    assert.match(s.text, /username is taken/i, 'the server reason stays visible');
    assert.equal(s.invalid, true, 'field is flagged on an async rejection');
    assert.equal(s.linked, true, 'the visible server error is linked to the field');
    assert.equal(s.focused, true, 'focus returns to the field needing correction');
});
