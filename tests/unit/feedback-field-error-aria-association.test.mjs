// A11y regression (WCAG 3.3.1 / 4.1.2): the Settings -> Feedback form shows a
// visible "Feedback must be at least 10 characters" error in #feedback-error,
// but the offending #feedback-content textarea was never flagged aria-invalid
// and never referenced the error via aria-describedby. A screen-reader user
// was told neither that the field was invalid nor why.
//
// Scalar/boolean assertions on the rendered ARIA state -- no DOM deep-diff.
// These must fail on the unfixed source.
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
    // The module imports the real API facade, so keep its request path
    // deterministic instead of letting it attempt a network fetch.
    globalThis.fetch = async () => new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

// The module resolves bare `document`/`window` globals at call time.
installGlobals();
const { setupFeedbackForm } = await import(
    '../../src/js/settings/feedback/index.js?feedback-field-error-aria'
);

// No #feedback-status on purpose: loadFeedbackStatus() then returns early and
// makes no network calls, so these tests stay deterministic.
function render() {
    document.body.innerHTML = `
        <form id="feedback-form">
            <textarea id="feedback-content"></textarea>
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
    };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function submit(form) {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
}

/** Scalar snapshot of the feedback field's ARIA/error state. */
function fieldState(content, error) {
    const describedBy = content.getAttribute('aria-describedby') || '';
    const resolved = describedBy.split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    return {
        invalid: content.getAttribute('aria-invalid') === 'true',
        describedBy,
        errorAssociated: resolved.includes(error),
        errorText: error.textContent.trim(),
    };
}

test('short feedback: field is flagged invalid and its visible error is associated', async () => {
    installGlobals();
    const { form, content, error } = render();
    content.value = 'too short';

    await submit(form);

    const state = fieldState(content, error);
    assert.equal(state.errorText, 'Feedback must be at least 10 characters',
        'the visible validation error is shown');
    assert.equal(state.invalid, true, 'the feedback field must be flagged aria-invalid=true');
    assert.equal(state.describedBy.length > 0, true,
        'the feedback field must reference its error via aria-describedby');
    assert.equal(state.errorAssociated, true,
        'aria-describedby must resolve to the element holding the visible error');
});

test('successful submission clears the invalid state and the error', async () => {
    installGlobals();
    const { form, content, error } = render();
    content.value = 'This is detailed, useful feedback.';
    await submit(form);
    assert.equal(fieldState(content, error).invalid, false,
        'a clean submit leaves the field valid');

    content.value = 'short';
    await submit(form);
    assert.equal(fieldState(content, error).invalid, true, 'precondition: short feedback is invalid');

    content.value = 'This is another detailed piece of feedback.';
    await submit(form);
    const reset = fieldState(content, error);
    assert.equal(reset.invalid, false, 'aria-invalid must be cleared after a successful submit');
    assert.equal(reset.errorText, '', 'the visible error must be cleared after a successful submit');
});

test('form reset clears aria-invalid and the visible error', async () => {
    installGlobals();
    const { form, content, error } = render();
    content.value = 'short';
    await submit(form);
    assert.equal(fieldState(content, error).invalid, true, 'precondition: submit flagged the field invalid');

    form.reset();
    const reset = fieldState(content, error);
    assert.equal(reset.invalid, false, 'aria-invalid must be cleared on form reset');
    assert.equal(reset.errorText, '', 'the visible error must be cleared on form reset');
});
