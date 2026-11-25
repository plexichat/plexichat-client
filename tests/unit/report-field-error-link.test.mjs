// A11y regression (WCAG 3.3.1 / 4.1.2): the "Report Content" modal wrote every
// client-side validation failure only into the form-level #report-error node.
// The offending control was never flagged aria-invalid, never referenced the
// message via aria-describedby, kept focus on the submit button, and stayed
// invalid after the user corrected it.
//
// Scalar/boolean assertions on the rendered ARIA state only: no happy-dom deep
// diffs. These must fail on the unfixed source. Server-side errors keep their
// inline-only behaviour and are asserted to stay untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;
globalThis.AppState = {
    servers: [],
    channels: [],
    currentServer: {},
    currentChannel: { id: 'channel-1' },
    currentUser: { id: 'user-1' },
};
const toasts = [];
globalThis.showToast = (message, type) => { toasts.push({ message, type }); };
globalThis.PlexiAPI = { submitEnhancedReport: async () => ({}) };
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showEnhancedReportModal } = await import(
    '../../src/js/features/reports.js?field-error-link'
);

async function open() {
    document.getElementById('enhanced-report-modal')?.remove();
    await showEnhancedReportModal({ id: 'msg-1', author_id: 'user-2' });
    toasts.length = 0;
    return document.getElementById('enhanced-report-modal');
}

async function submit() {
    const form = document.getElementById('enhanced-report-form');
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
}

/** Scalar snapshot of the reason field's error association state. */
function state() {
    const field = document.getElementById('report-reason');
    const error = document.getElementById('report-error');
    const describedBy = field.getAttribute('aria-describedby') || '';
    const resolved = describedBy.split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    return {
        invalid: field.getAttribute('aria-invalid') === 'true',
        describedBy,
        associated: resolved.includes(error),
        errorText: error.textContent.trim(),
        announced: error.getAttribute('role') === 'alert',
        focused: document.activeElement === field,
    };
}

test('an empty reason is flagged, announced, linked and focused', async () => {
    const modal = await open();
    modal.querySelector('button[type="submit"]').focus();
    assert.equal(document.activeElement === modal.querySelector('button[type="submit"]'), true,
        'precondition: focus starts on the submit button');

    await submit();

    const s = state();
    assert.equal(s.errorText, 'Reason is required', 'the specific reason is visible');
    assert.equal(s.invalid, true, 'the reason field must be flagged aria-invalid=true');
    assert.equal(s.associated, true,
        'aria-describedby must resolve to the element holding the visible error');
    assert.equal(s.announced, true, 'the error must be announced via role=alert');
    assert.equal(s.focused, true, 'focus must move to the first invalid field');
});

test('correcting the reason clears the invalid state and its error', async () => {
    await open();
    const field = document.getElementById('report-reason');
    await submit();
    assert.equal(state().invalid, true, 'precondition: the field is flagged invalid');

    field.value = 'This is unsafe';
    field.dispatchEvent(new window.Event('input', { bubbles: true }));

    const cleared = state();
    assert.equal(cleared.invalid, false, 'aria-invalid must be removed on correction');
    assert.equal(cleared.errorText, '', 'the inline error must clear on correction');
    assert.equal(cleared.associated, false, 'a stale aria-describedby link must not remain');
});

test('the error id is appended to, not replace, an existing description', async () => {
    const modal = await open();
    const field = modal.querySelector('#report-reason');
    const hint = document.createElement('div');
    hint.id = 'reason-hint';
    document.body.appendChild(hint);
    field.setAttribute('aria-describedby', 'reason-hint');

    await submit();
    let s = state();
    const flaggedTokens = s.describedBy.split(/\s+/).filter(Boolean);
    assert.equal(flaggedTokens.includes('reason-hint'), true, 'existing descriptor is kept');
    assert.equal(flaggedTokens.includes('report-error'), true, 'error id is appended');
    assert.equal(s.associated, true, 'the appended id resolves to the visible error');

    field.value = 'This is unsafe';
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
    s = state();
    const clearedTokens = s.describedBy.split(/\s+/).filter(Boolean);
    assert.equal(clearedTokens.includes('reason-hint'), true, 'existing descriptor survives clearing');
    assert.equal(clearedTokens.includes('report-error'), false, 'stale error id is removed');
    hint.remove();
});

test('a server error still surfaces inline without flagging the field', async () => {
    await open();
    globalThis.PlexiAPI.submitEnhancedReport = async () => ({ error: { message: 'Server said no' } });
    document.getElementById('report-reason').value = 'This is unsafe';

    await submit();

    const s = state();
    assert.equal(s.errorText, 'Server said no', 'server error message is still shown inline');
    assert.equal(s.invalid, false, 'a server error is not a client-side field error');
    assert.equal(s.associated, false, 'the field is not linked for a server error');
});
