// A11y regression (WCAG 3.3.1 / 4.1.2): the Settings -> Feedback form wrote a
// short-content validation error into #feedback-error but left focus on the
// submit button, never announced the message via role=alert, and kept the
// textarea flagged aria-invalid after the user corrected it. Mirror the
// twofa.js / reports.js field-error pattern: flag, announce, link, focus, and
// clear on correction.
//
// Scalar/boolean assertions on the rendered ARIA state only -- no happy-dom
// deep diffs. These must fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });

function installGlobals() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.Event = win.Event;
    win.showToast = () => {};
    globalThis.showToast = win.showToast;
    win.renderSpinner = () => '<span class="spinner"></span>';
    globalThis.renderSpinner = win.renderSpinner;
    globalThis.PlexiAPI = {
        token: null,
        request: async () => ({}),
    };
    globalThis.fetch = async () => new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

installGlobals();
const { setupFeedbackForm } = await import(
    '../../src/js/settings/feedback/index.js?feedback-field-error-focus-clear'
);

// No #feedback-status on purpose: loadFeedbackStatus() returns early and makes
// no network calls, so these tests stay deterministic.
function render() {
    document.body.innerHTML = `
        <form id="feedback-form">
            <span id="feedback-hint">Tell us what you think</span>
            <textarea id="feedback-content" aria-describedby="feedback-hint"></textarea>
            <select id="feedback-category"><option value="general">General</option></select>
            <span id="feedback-char-count">0</span>
            <div id="feedback-rating-stars"></div>
            <input type="hidden" id="feedback-rating" value="" />
            <div class="error-message" id="feedback-error"></div>
            <button type="submit" id="submit-feedback-btn">Submit Feedback</button>
        </form>`;
    setupFeedbackForm();
    return {
        form: document.getElementById('feedback-form'),
        content: document.getElementById('feedback-content'),
        error: document.getElementById('feedback-error'),
        hint: document.getElementById('feedback-hint'),
    };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function submit(form) {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
}

/** Scalar snapshot of the feedback field's ARIA/error state. */
function state(content, error) {
    const describedBy = (content.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter(Boolean);
    const resolved = describedBy
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    return {
        invalid: content.getAttribute('aria-invalid') === 'true',
        describedBy,
        errorAssociated: resolved.includes(error),
        errorText: error.textContent.trim(),
        announced: error.getAttribute('role') === 'alert',
        focused: document.activeElement === content,
    };
}

test('short feedback is flagged, announced, linked and focused', async () => {
    installGlobals();
    const { form, content, error } = render();
    content.value = 'too short';
    document.getElementById('submit-feedback-btn').focus();

    await submit(form);

    const s = state(content, error);
    assert.equal(s.errorText, 'Feedback must be at least 10 characters',
        'the specific validation reason is visible');
    assert.equal(s.invalid, true, 'the feedback field must be flagged aria-invalid=true');
    assert.equal(s.announced, true, 'the error must be announced via role=alert');
    assert.equal(s.errorAssociated, true,
        'aria-describedby must resolve to the element holding the visible error');
    assert.equal(s.describedBy.includes('feedback-hint'), true,
        'an existing aria-describedby hint must be preserved');
    assert.equal(s.focused, true, 'focus must move to the first invalid control');
});

test('correcting the feedback clears the flag, message and stale link', async () => {
    installGlobals();
    const { form, content, error } = render();
    content.value = 'short';
    await submit(form);
    assert.equal(state(content, error).invalid, true,
        'precondition: short feedback is flagged invalid');

    content.value = 'This is now detailed, useful feedback.';
    content.dispatchEvent(new win.Event('input', { bubbles: true }));

    const cleared = state(content, error);
    assert.equal(cleared.invalid, false, 'aria-invalid must be removed on correction');
    assert.equal(cleared.errorText, '', 'the inline error must clear on correction');
    assert.equal(cleared.errorAssociated, false,
        'a stale aria-describedby link must not be left behind');
    assert.deepEqual(cleared.describedBy, ['feedback-hint'],
        'only the pre-existing hint reference survives');
});

test('a clean submit leaves the field unflagged and unlinked', async () => {
    installGlobals();
    const { form, content, error } = render();
    content.value = 'This is detailed, useful feedback.';
    await submit(form);

    const s = state(content, error);
    assert.equal(s.invalid, false, 'a valid submit must not flag the field');
    assert.equal(s.errorText, '', 'no error text is shown');
    assert.equal(s.errorAssociated, false,
        'the error node must not be linked when there is no error');
});
